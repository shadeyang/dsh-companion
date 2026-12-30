#include "denoise.h"
#include "english.h"
// Local, line-delimited worker. No interpreter, model download or audio files.
#import <Foundation/Foundation.h>
#include "sherpa-onnx/c-api/c-api.h"
#include <algorithm>
#include <cmath>
#include <iostream>
#include <vector>
#include <unistd.h>

static const SherpaOnnxOfflineRecognizer *asr;
static const SherpaOnnxOfflineTts *tts;
static std::unique_ptr<companion::english::Lexicon> english;
static NSDictionary *fail(NSString *reason) { return @{@"error":reason}; }

static NSDictionary *prepareRecognizer() {
  if (!asr) {
    SherpaOnnxOfflineRecognizerConfig c{};
    c.feat_config.sample_rate=16000;
    c.feat_config.feature_dim=80;
    c.model_config.sense_voice={"asr/model.int8.onnx","auto",1};
    c.model_config.tokens="asr/tokens.txt";
    c.model_config.num_threads=4;
    c.model_config.provider="cpu";
    c.decoding_method="greedy_search";
    asr=SherpaOnnxCreateOfflineRecognizer(&c);
    if (!asr) return fail(@"ASR_MODEL");
  }
  return nil;
}

static NSDictionary *recognize(NSArray *samples) {
  if (![samples isKindOfClass:NSArray.class] || !samples.count || samples.count > 960000)
    return fail(@"INVALID_AUDIO");
  if (NSDictionary *error = prepareRecognizer()) return error;
  std::vector<float> buffer;
  buffer.reserve(samples.count);
  for (id n in samples) {
    if (![n isKindOfClass:NSNumber.class] || !std::isfinite([n floatValue])) return fail(@"INVALID_AUDIO");
    buffer.push_back([n floatValue]);
  }
  suppressFloor(buffer);
  auto s=SherpaOnnxCreateOfflineStream(asr);
  if (!s) return fail(@"ASR_STREAM");
  SherpaOnnxAcceptWaveformOffline(s,16000,buffer.data(),(int)buffer.size());
  SherpaOnnxDecodeOfflineStream(asr,s);
  auto r=SherpaOnnxGetOfflineStreamResult(s);
  NSString *text=(r && r->text) ? [NSString stringWithUTF8String:r->text] : nil;
  if (r) SherpaOnnxDestroyOfflineRecognizerResult(r);
  SherpaOnnxDestroyOfflineStream(s);
  return text ? @{@"text":[text stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet]} : fail(@"ASR_RESULT");
}

static NSDictionary *encodeWave(const SherpaOnnxGeneratedAudio *a) {
  if (!a || a->n<=0 || a->sample_rate<=0) return fail(@"EMPTY_VOICE");
  const uint32_t hz=a->sample_rate, bytes=a->n*2;
  NSMutableData *data=[NSMutableData dataWithLength:44+bytes];
  auto p=(uint8_t *)data.mutableBytes;
  memcpy(p,"RIFF\0\0\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0",24);
  auto put32=[&](int offset,uint32_t v){ memcpy(p+offset,&v,4); };
  put32(4,36+bytes); put32(24,hz); put32(28,2*hz);
  memcpy(p+32,"\x02\0\x10\0data",8); put32(40,bytes);
  int frames=std::max(1,(int)std::round(.02*hz));
  std::vector<double> levels;
  double peak=0;
  for (int i=0;i<a->n;i+=frames) {
    double energy=0;
    for (int j=i;j<std::min(i+frames,a->n);++j) {
      double v=a->samples[j];
      if (!std::isfinite(v)) return fail(@"INVALID_VOICE");
      energy+=v*v;
      int16_t pcm=(int16_t)std::clamp(std::floor(v*32768.),-32768.,32767.);
      memcpy(p+44+j*2,&pcm,2);
    }
    levels.push_back(std::sqrt(energy/frames));
    peak=std::max(peak,levels.back());
  }
  if (peak<=0) return fail(@"SILENT_VOICE");
  NSMutableArray *volumes=[NSMutableArray array];
  for (auto v:levels) [volumes addObject:@(v/peak)];
  return @{@"audio":[data base64EncodedStringWithOptions:0],@"slice_length":@20,@"volumes":volumes};
}

static NSDictionary *voiceprint(NSArray *samples) {
  if (![samples isKindOfClass:NSArray.class] || samples.count<2560 || samples.count>960000)
    return fail(@"TOO_SHORT");
  // Drop silent margins, require voiced frames, cap inference cost on long turns.
  std::vector<float> v;
  v.reserve(samples.count);
  for (id n in samples) {
    if (![n isKindOfClass:NSNumber.class] || !std::isfinite([n floatValue]) || std::abs([n floatValue])>1.1f)
      return fail(@"INVALID_AUDIO");
    v.push_back([n floatValue]);
  }
  const double threshold = speechFloor(v);
  int first=-1,last=0,speech=0;
  for(int i=0;i+320<=(int)v.size();i+=320){
    double power=0;
    for(int j=i;j<i+320;++j)power+=v[j]*v[j];
    if(power/320>threshold)speech+=320;
    if(power/320>.000016){
      if(first<0)first=i;
      last=i+320;
    }
  }
  if(speech<2560 || last-first<2560)return fail(@"TOO_SHORT");
  static const SherpaOnnxSpeakerEmbeddingExtractor *engine=nullptr;
  if(!engine){
    if(access("speaker.onnx",R_OK))return fail(@"SPEAKER_MODEL");
    SherpaOnnxSpeakerEmbeddingExtractorConfig config{};
    config.model="speaker.onnx";
    config.num_threads=2;
    config.provider="cpu";
    engine=SherpaOnnxCreateSpeakerEmbeddingExtractor(&config);
  }
  if(!engine)return fail(@"SPEAKER_MODEL");
  auto s=SherpaOnnxSpeakerEmbeddingExtractorCreateStream(engine);
  if(!s)return fail(@"SPEAKER_MODEL");
  int start=std::max(0,first-800);
  int count=std::min(16000*12,std::min((int)v.size(),last+800)-start);
  // Give the extractor a stable analysis window for very short speech. Count
  // only the original voiced frames for matching and enrollment. Never repeat
  // samples in the ASR stream.
  if(count<16000){
    std::vector<float> clip;
    clip.reserve(32000);
    while(clip.size()<19200){
      clip.insert(clip.end(),v.begin()+start,v.begin()+start+count);
      clip.insert(clip.end(),1600,0.f);
    }
    SherpaOnnxOnlineStreamAcceptWaveform(s,16000,clip.data(),(int)clip.size());
  }else{
    SherpaOnnxOnlineStreamAcceptWaveform(s,16000,v.data()+start,count);
  }
  SherpaOnnxOnlineStreamInputFinished(s);
  auto vector=SherpaOnnxSpeakerEmbeddingExtractorIsReady(engine,s)
    ? SherpaOnnxSpeakerEmbeddingExtractorComputeEmbedding(engine,s) : nullptr;
  SherpaOnnxDestroyOnlineStream(s);
  if(!vector)return fail(@"TOO_SHORT");
  NSMutableArray *values=[NSMutableArray array];
  int dims=SherpaOnnxSpeakerEmbeddingExtractorDim(engine);
  for(int i=0;i<dims;i++)if(std::isfinite(vector[i]))[values addObject:@(vector[i])];
  SherpaOnnxSpeakerEmbeddingExtractorDestroyEmbedding(vector);
  if((int)values.count!=dims)return fail(@"TOO_SHORT");
  return @{@"vector":values,@"voiced":@(speech)};
}

static NSDictionary *process(NSDictionary *job) {
  if (![job isKindOfClass:NSDictionary.class]) return fail(@"INVALID_REQUEST");
  NSString *op=job[@"op"];
  if ([@"speaker" isEqual:op]) return voiceprint(job[@"samples"]);
  if ([@"warm-asr" isEqual:op]) return prepareRecognizer() ?: @{@"ready":@YES};
  if ([@"asr" isEqual:op]) return recognize(job[@"samples"]);
  if (![@"tts" isEqual:op] && ![@"warm" isEqual:op]) return fail(@"INVALID_OPERATION");
  if (!tts) {
    SherpaOnnxOfflineTtsConfig c{};
    auto &v=c.model.vits;
    v.model="tts/model.onnx"; v.lexicon="tts/lexicon.txt";
    v.tokens="tts/tokens.txt"; v.dict_dir="tts/dict";
    v.noise_scale=.667f; v.noise_scale_w=.8f; v.length_scale=1;
    c.model.num_threads=3; c.model.provider="cpu";
    c.rule_fsts="tts/number.fst,tts/phone.fst,tts/date.fst,tts/new_heteronym.fst";
    c.max_num_sentences=2; c.silence_scale=1;
    // Keep the downloaded lexicon read-only. Failure to create the temporary
    // vocabulary must not disable the stock voice.
    auto lookup=std::make_unique<companion::english::Lexicon>();
    auto file=lookup->prepare(v.lexicon);
    if (file) {
      const auto path="/dev/fd/"+std::to_string(fileno(file.get()));
      v.lexicon=path.c_str();
      tts=SherpaOnnxCreateOfflineTts(&c);
      if (tts) english=std::move(lookup);
    }
    if (!tts) {
      v.lexicon="tts/lexicon.txt";
      tts=SherpaOnnxCreateOfflineTts(&c);
    }
    if (!tts) return fail(@"TTS_MODEL");
  }
  if ([@"warm" isEqual:op]) return @{@"ready":@YES};
  NSString *text=job[@"text"];
  if (![text isKindOfClass:NSString.class] || !text.length || text.length>300) return fail(@"INVALID_TEXT");
  const std::string input=text.UTF8String;
  const auto phrase=english ? english->render(input) : input;
  auto a=SherpaOnnxOfflineTtsGenerate(tts,phrase.c_str(),0,1.f);
  NSDictionary *response=encodeWave(a);
  if (a) SherpaOnnxDestroyOfflineTtsGeneratedAudio(a);
  return response;
}

int main(int argc,char **argv) {
  if (argc!=2 || chdir(argv[1])!=0) return 1;
  FILE *out=fdopen(dup(STDOUT_FILENO),"w");
  dup2(STDERR_FILENO,STDOUT_FILENO);
  std::string line;
  while (std::getline(std::cin,line)) {
    @autoreleasepool {
      NSData *input=[NSData dataWithBytesNoCopy:line.data() length:line.size() freeWhenDone:NO];
      auto result=process([NSJSONSerialization JSONObjectWithData:input options:0 error:nil]);
      NSData *message=[NSJSONSerialization dataWithJSONObject:result options:0 error:nil];
      fwrite(message.bytes,1,message.length,out);
      fputc('\n',out);
      fflush(out);
    }
  }
  if (tts) SherpaOnnxDestroyOfflineTts(tts);
  if (asr) SherpaOnnxDestroyOfflineRecognizer(asr);
}
