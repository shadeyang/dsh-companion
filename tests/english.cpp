// Exercise the same C++ frontend used by the macOS voice worker, with a
// disposable dictionary and no voice model, audio device or platform SDK.
#include "../media/english.h"
#include <cassert>
#include <iostream>

using namespace companion::english;
int main(int argc, char **argv) {
  assert(argc == 2);
  Lexicon lex;
  assert(!lex.prepare("no-such-lexicon"));
  assert(lex.render("GitHub") == "GitHub");
  auto file = lex.prepare(argv[1]);
  assert(file);
  std::unordered_map<string, string> sounds;
  char line[256];
  while (std::fgets(line, sizeof(line), file.get())) {
    std::istringstream row(line);
    string key, ph;
    int tone;
    if (!(row >> key >> ph >> tone) || key.front() != char(0xee)) continue;
    assert(key.size() == 3 && tone >= 7 && tone <= 10);
    if (tone != 7) ph += char('0' + tone - 8);
    assert(sounds.emplace(key, ph).second);
  }
  assert(sounds.size() == 69);
  // The engine has loaded the dictionary before the first request.
  file.reset();
  const auto asPhones = [&](const string &word) {
    const auto encoded = lex.render(word);
    assert(!encoded.empty() && encoded.size() % 3 == 0);
    string phones;
    for (size_t i = 0; i < encoded.size(); i += 3) {
      if (i) phones += ' ';
      phones += sounds.at(encoded.substr(i, 3));
    }
    return phones;
  };
  for (const auto &[word, expected] : names())
    assert(asPhones(word) == expected);
  assert(asPhones("GitHub") == "g ih1 t hh ah2 b");
  assert(asPhones("WORKSPACE") == "w er1 k s p ey2 s");
  assert(asPhones("WebSocket") == "w eh1 b s aa2 k ah0 t");
  assert(asPhones("README") == "r iy1 d m iy2");
  assert(asPhones("JSON") == "jh ey1 s ah0 n");
  assert(lex.render("CPU GPU HTTP") == "c p u g p u h t t p");
  assert(lex.render("API") == lex.render("A P I"));
  assert(lex.render("AI") == lex.render("A I"));
  assert(lex.render("Hello Computer, WORLD!") == "hello computer, world!");
  assert(lex.render("VoiceAssistant") == "voice assistant");
  assert(lex.render("voiceassistant") == "voice assistant");
  assert(lex.render("VoiceOver") == "voiceover");
  assert(lex.render("GitHubDesktop") == lex.render("GitHub") + " desktop");
  assert(lex.render("请在GitHub打开README。🙂") ==
         "请在" + lex.render("GitHub") + "打开" + lex.render("README") + "。🙂");
  assert(lex.render("中文，123。🙂") == "中文，123。🙂");
  assert(lex.render("浅色\ue001图标") == "浅色 图标");
  assert(asPhones("Zelvona") == "z eh1 l v aa0 n ae0");
  assert(asPhones("shume") == "sh uw1 m");
  assert(lex.render(string(90, 'x')) == string(90, 'x'));
  std::cout << "English frontend passed" << std::endl;
}
