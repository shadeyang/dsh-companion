#pragma once
#include <Accelerate/Accelerate.h>
#include <algorithm>
#include <array>
#include <cmath>
#include <vector>

// A second, conservative pass after the browser's echo cancellation. Estimate
// stationary noise from quiet windows, never from the loudest speaker.
static void suppressFloor(std::vector<float>& pcm) {
  constexpr int bits=9, n=1<<bits, hop=n/2;
  const int count=(int)pcm.size();
  if(count<8*n)return;
  std::vector<std::pair<float,int>> levels;
  for(int p=0;p+n<=count;p+=hop){
    float e=0;
    vDSP_measqv(pcm.data()+p,1,&e,n);
    levels.emplace_back(e,p);
  }
  std::sort(levels.begin(),levels.end());
  const auto m=std::max<size_t>(4,levels.size()/8);
  const float floor=levels[m-1].first;
  if(floor<.0015f*.0015f || levels[levels.size()*9/10].first<floor*6 ||
     levels[0].first<floor*.30f)return;
  static FFTSetup setup=vDSP_create_fftsetup(bits,kFFTRadix2);
  if(!setup)return;
  std::array<float,n> real{}, imag{}, win{}, noise{}, energy{};
  DSPSplitComplex z{real.data(),imag.data()};
  for(int i=0;i<n;i++)win[i]=std::sin(M_PI*(i+.5)/n);
  auto analyze=[&](int p){
    for(int i=0;i<n;i++){
      real[i]=p+i>=0&&p+i<count?pcm[p+i]*win[i]:0;
      imag[i]=0;
    }
    vDSP_fft_zip(setup,&z,1,bits,FFT_FORWARD);
    vDSP_zvmags(&z,1,energy.data(),1,n);
  };
  for(size_t k=0;k<m;k++){
    analyze(levels[k].second);
    for(int j=0;j<n;j++) noise[j]+=energy[j]/m;
  }
  std::vector<float> out(count);
  for(int p=-hop;p<count;p+=hop){
    analyze(p);
    for(int j=0;j<n;j++){
      const auto left=(j+n-1)%n,right=(j+1)%n;
      const float bg=(noise[left]+noise[j]+noise[right])/3;
      const float power=(energy[left]+energy[j]+energy[right])/3;
      const float gain=std::clamp(1.f-1.05f*bg/(power+1e-10f),.30f,1.f);
      real[j]*=gain; imag[j]*=gain;
    }
    vDSP_fft_zip(setup,&z,1,bits,FFT_INVERSE);
    for(int i=0;i<n;i++)
      if(p+i>=0&&p+i<count)out[p+i]+=real[i]*win[i]/n;
  }
  pcm.swap(out);
}

// Preserve the spectral signature for CAM++. Ignore stationary background
// when measuring voiced duration, including the pre-roll and trailing silence.
static double speechFloor(const std::vector<float>& pcm) {
  constexpr double minimum=.000016;
  std::vector<float> levels;
  for(size_t p=0;p+320<=pcm.size();p+=320){
    float power;
    vDSP_measqv(pcm.data()+p,1,&power,320);
    levels.push_back(power);
  }
  if(levels.size()<12)return minimum;
  std::sort(levels.begin(),levels.end());
  const float low=levels[levels.size()/8];
  if(levels.front()<low*.3 || levels[levels.size()*9/10]<low*6)return minimum;
  return std::max(minimum,low*2.5);
}
