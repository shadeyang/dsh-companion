#pragma once

// Pronunciation for the local Mandarin/English Melo model only. The upstream
// frontend spells every character of an unknown word. Give it one dictionary
// token per sound instead. No synthetic spelling enters the transcript.
#include <algorithm>
#include <cctype>
#include <cstdio>
#include <fstream>
#include <memory>
#include <sstream>
#include <string>
#include <unordered_map>
#include <unordered_set>
#include <utility>

namespace companion::english {
using std::string;
// Keep libc-specific function attributes out of the template argument.
struct FileCloser {
  void operator()(std::FILE *file) const noexcept { std::fclose(file); }
};
using File = std::unique_ptr<std::FILE, FileCloser>;

inline bool upper(char c) { return c >= 'A' && c <= 'Z'; }
inline bool lower(char c) { return c >= 'a' && c <= 'z'; }
inline bool letter(char c) { return lower(c) || upper(c); }
inline string lowercase(string s) {
  for (char &c : s)
    if (upper(c)) c += 'a' - 'A';
  return s;
}

// The numbers on English vowels denote unstressed, primary and secondary
// stress. In this model those are tones 8, 9 and 10. Consonants have tone 7.
inline const std::unordered_map<string, string> &names() {
  static const std::unordered_map<string, string> entries = {
      {"git", "g ih1 t"},
      {"github", "g ih1 t hh ah2 b"},
      {"gitlab", "g ih1 t l ae2 b"},
      {"gitignore", "g ih1 t ih0 g n ao2 r"},
      {"workspace", "w er1 k s p ey2 s"},
      {"workspaces", "w er1 k s p ey2 s ih0 z"},
      {"websocket", "w eh1 b s aa2 k ah0 t"},
      {"websockets", "w eh1 b s aa2 k ah0 t s"},
      {"readme", "r iy1 d m iy2"},
      {"codex", "k ow1 d eh2 k s"},
      {"google", "g uw1 g ah0 l"},
      {"youtube", "y uw1 t uw2 b"},
      {"chatgpt", "ch ae1 t jh iy1 p iy1 t iy1"},
      {"openai", "ow1 p ah0 n ey1 ay1"},
      {"vscode", "v iy1 eh1 s k ow1 d"},
      {"macos", "m ae1 k ow1 eh1 s"},
      {"ios", "ay1 ow1 eh1 s"},
      {"iphone", "ay1 f ow2 n"},
      {"ipad", "ay1 p ae2 d"},
      {"linux", "l ih1 n ah0 k s"},
      {"ubuntu", "uw0 b uh1 n t uw0"},
      {"javascript", "jh aa1 v ah0 s k r ih2 p t"},
      {"typescript", "t ay1 p s k r ih2 p t"},
      {"plugin", "p l ah1 g ih2 n"},
      {"plugins", "p l ah1 g ih2 n z"},
      {"json", "jh ey1 s ah0 n"},
      {"yaml", "y ae1 m ah0 l"},
      {"nginx", "eh1 n jh ah0 n eh1 k s"},
      {"kubernetes", "k uw2 b er0 n eh1 t iy0 z"},
      {"redis", "r eh1 d ih0 s"},
      {"vue", "v y uw1"},
      {"vite", "v iy1 t"},
      {"pytorch", "p ay1 t ao2 r ch"},
      {"login", "l ao1 g ih2 n"},
      {"docs", "d aa1 k s"},
      {"localhost", "l ow1 k ah0 l hh ow2 s t"},
      {"upload", "ah1 p l ow2 d"},
      {"chatbot", "ch ae1 t b aa2 t"},
      {"chatbots", "ch ae1 t b aa2 t s"},
      {"bluetooth", "b l uw1 t uw2 th"},
      {"wifi", "w ay1 f ay2"},
      {"wechat", "w iy1 ch ae2 t"},
      {"async", "ey1 s ih2 ng k"},
      {"bot", "b aa1 t"},
      {"backend", "b ae1 k eh2 n d"},
      {"frontend", "f r ah1 n t eh2 n d"},
      {"gif", "g ih1 f"},
      {"emoji", "ih0 m ow1 jh iy0"},
      {"sqlite", "eh1 s k y uw1 eh1 l l ay1 t"},
      {"qwen", "ch w eh1 n"},
      {"sherpa", "sh er1 p ah0"},
  };
  return entries;
}

// For a new name or coinage with no known decomposition, use approximate
// English letter-to-sound rules. Digraphs precede letters, and the first
// vowel gets primary stress. Do not try to guess short initialisms.
inline string soundOut(const string &word) {
  static const std::pair<const char *, const char *> groups[] = {
      {"tion", "sh ah0 n"}, {"sion", "zh ah0 n"}, {"tch", "ch"},  {"igh", "ay"},  {"dge", "jh"},
      {"sch", "s k"},       {"ing", "ih ng"},     {"ch", "ch"},   {"sh", "sh"},   {"th", "th"},
      {"ph", "f"},          {"ck", "k"},          {"wh", "w"},    {"qu", "k w"},  {"ng", "ng"},
      {"ee", "iy"},         {"ea", "iy"},         {"oo", "uw"},   {"ai", "ey"},   {"ay", "ey"},
      {"ow", "ow"},         {"oa", "ow"},         {"oi", "oy"},   {"oy", "oy"},   {"au", "ao"},
      {"ew", "uw"},         {"ou", "aw"},         {"ar", "aa r"}, {"or", "ao r"}, {"er", "er"},
      {"ir", "er"},         {"ur", "er"},
  };
  static const char *letters[] = {"ae", "b", "k",  "d", "eh", "f",   "g", "hh", "ih",
                                  "jh", "k", "l",  "m", "n",  "aa",  "p", "k",  "r",
                                  "s",  "t", "ah", "v", "w",  "k s", "y", "z"};
  string result;
  bool stressed = false;
  auto add = [&](const string &phones) {
    std::istringstream input(phones);
    for (string p; input >> p;) {
      if (p.find_first_of("aeiou") == 0 && !std::isdigit(static_cast<unsigned char>(p.back()))) {
        p += stressed ? '0' : '1';
        stressed = true;
      }
      if (!result.empty()) result += ' ';
      result += p;
    }
  };
  for (size_t i = 0; i < word.size();) {
    bool matched = false;
    for (auto [pattern, phones] : groups) {
      const size_t size = std::char_traits<char>::length(pattern);
      if (word.compare(i, size, pattern) != 0) continue;
      add(phones);
      i += size;
      matched = true;
      break;
    }
    if (matched) continue;
    const char c = word[i], next = word[i + 1];
    if (i == 0 && ((c == 'k' && next == 'n') || (c == 'w' && next == 'r'))) {
      ++i;
      continue;
    }
    if (c == 'e' && !next && stressed) break;
    const bool soft = next == 'e' || next == 'i' || next == 'y';
    if (i > 0 && c == 'e' && next == 'd' && i + 2 == word.size() && stressed && word[i - 1] != 'd' &&
        word[i - 1] != 't') {
      ++i;
      continue;
    }
    if (c == 'c' && soft)
      add("s");
    else if (c == 'g' && soft)
      add("jh");
    else if (c == 'y' && i > 0)
      add(next ? "ih" : "iy");
    else if (i + 3 == word.size() && word.back() == 'e' && string("aeiou").find(next) == string::npos &&
             (c == 'a' || c == 'i' || c == 'o' || c == 'u'))
      add(c == 'a' ? "ey" : c == 'i' ? "ay" : c == 'o' ? "ow" : "uw");
    else
      add(letters[c - 'a']);
    i += c == next ? 2 : 1;
  }
  return result;
}

class Lexicon {
  std::unordered_set<string> words;
  std::unordered_map<string, string> phones;
  std::unordered_map<string, string> terms;

  string encode(const string &pronunciation) const {
    std::istringstream input(pronunciation);
    string result;
    for (string p; input >> p;) {
      auto entry = phones.find(p);
      if (entry == phones.end()) return {};
      result += entry->second;
    }
    return result;
  }

  bool known(const string &word) const { return words.count(word) || terms.count(word); }

  string lookup(const string &word) const {
    auto term = terms.find(word);
    return term != terms.end() ? term->second : word;
  }

  string convert(const string &original) const {
    const auto word = lowercase(original);
    static const std::unordered_set<string> initials = {
        "ai",  "api", "asr", "cpu", "gpu", "cli", "dsh", "gpt", "html", "css", "http", "https", "ip",
        "llm", "mcp", "npm", "sdk", "sql", "ssh", "tts", "ui",  "url",  "usb", "ux",   "vpn"};
    // Preserve conventional letter names, including A in API. Words such
    // as README and JSON are pronounced as words even in all caps.
    const bool caps = std::all_of(original.begin(), original.end(), upper);
    if (initials.count(word) || (caps && word.size() <= 4 && !known(word))) {
      string spelled;
      for (char c : word) {
        if (!spelled.empty()) spelled += ' ';
        spelled += c == 'a' ? phones.at("ey1") : string(1, c);
      }
      return spelled;
    }
    if (original == "A") return phones.at("ey1");
    if (known(word) || word.size() < 3 || word.size() > 48) return lookup(word);
    // Prefer explicit case boundaries, then two complete dictionary words.
    for (size_t i = original.size() - 1; i > 0; --i) {
      if (upper(original[i]) && (lower(original[i - 1]) || lower(original[i + 1])))
        return convert(original.substr(0, i)) + " " + convert(original.substr(i));
    }
    for (size_t i = word.size() - 3; i >= 3; --i) {
      if (known(word.substr(0, i)) && known(word.substr(i)))
        return lookup(word.substr(0, i)) + " " + lookup(word.substr(i));
    }
    if (word.find_first_of("aeiouy") == string::npos) return original;
    const auto sounds = encode(soundOut(word));
    return sounds.empty() ? original : sounds;
  }

public:
  // Build only from the installed vocabulary and a fixed phone inventory.
  // The anonymous file lives until sherpa has synchronously loaded it.
  File prepare(const char *base) {
    File file(std::tmpfile());
    std::ifstream source(base);
    if (!source || !file) return {};
    words.clear();
    phones.clear();
    terms.clear();
    for (string line; std::getline(source, line);) {
      const string word = line.substr(0, line.find(' '));
      if (!word.empty() && std::all_of(word.begin(), word.end(), lower)) words.insert(word);
      std::fprintf(file.get(), "%s\n", line.c_str());
    }
    if (source.bad() || words.empty()) return {};
    // Encode each phone/stress pair in one private-use Unicode scalar.
    auto add = [&](const string &name, const string &phone, int tone) {
      unsigned id = phones.size();
      const string key{char(0xee), char(0x80 + id / 64), char(0x80 + id % 64)};
      phones.emplace(name, key);
      std::fprintf(file.get(), "%s %s %d\n", key.c_str(), phone.c_str(), tone);
    };
    std::istringstream consonants("b ch d dh f g hh jh k l m n ng p r s sh t th v w y z zh");
    std::istringstream vowels("aa ae ah ao aw ay eh er ey ih iy ow oy uh uw");
    for (string p; consonants >> p;)
      add(p, p, 7);
    for (string p; vowels >> p;)
      for (int n = 0; n <= 2; ++n)
        add(p + char('0' + n), p, 8 + n);
    for (const auto &[term, pronunciation] : names()) {
      auto encoded = encode(pronunciation);
      if (encoded.empty()) return {};
      terms.emplace(term, encoded);
    }
    if (std::ferror(file.get()) || std::fseek(file.get(), 0, SEEK_SET)) return {};
    return file;
  }

  string render(const string &text) const {
    if (terms.empty()) return text;
    string result;
    for (size_t i = 0; i < text.size();) {
      // Do not interpret private-use glyphs pasted by the user as sounds.
      if (i + 2 < text.size() && (unsigned char)text[i] == 0xee &&
          ((unsigned char)text[i + 1] == 0x80 || (unsigned char)text[i + 1] == 0x81)) {
        i += 3;
        result += ' ';
        continue;
      }
      const size_t start = i;
      while (i < text.size() && letter(text[i]))
        ++i;
      if (i != start)
        result += convert(text.substr(start, i - start));
      else
        result += text[i++];
    }
    return result;
  }
};
} // namespace companion::english
