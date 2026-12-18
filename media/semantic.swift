// macOS supplies both models. Private text is accepted only on stdin.
import Foundation
import NaturalLanguage

let input = FileHandle.standardInput.readDataToEndOfFile()
guard input.count < 512 * 1024,
      let lines = try? JSONDecoder().decode([String].self, from: input),
      lines.count <= 256, let words = NLEmbedding.wordEmbedding(for: .simplifiedChinese)
else { exit(2) }
let sentences = NLEmbedding.sentenceEmbedding(for: .simplifiedChinese)
let tokenizer = NLTokenizer(unit: .word)
tokenizer.setLanguage(.simplifiedChinese)
let skip = Set("后来 以前 暖暖 你好 喜欢 知道 记得 叫什么 还有 那个 时候 什么 怎么 哪些 为什么 以及 对话 聊天 这样 这个 然后 现在 我们 自己 当时 首先 今天 明天 昨天 最近 之前 上次 上回 下次 一个 一起 一下 一些 那些 事情 多少 聊到 的话 我的 可以 真的 不是 已经 讲过 说过 回忆 平时 能不能 觉得 只要 告诉 记忆 名字 有没有 回答 只有 过去 每次 每天".split(separator:" ").map(String.init))

func encode(_ vector: [Double]) -> String {
    let norm = max(1e-10, sqrt(vector.reduce(0) { $0 + $1 * $1 }))
    let floats = vector.map { Float($0 / norm) }
    return floats.withUnsafeBytes { Data($0).base64EncodedString() }
}
var result = [[String]]()
for text in lines {
    tokenizer.string = text
    var row = [sentences?.vector(for: String(text.prefix(160))).map(encode) ?? ""]
    var unique = Set<String>()
    for range in tokenizer.tokens(for: text.startIndex..<text.endIndex) {
        let term = String(text[range])
        if term.count < 2 || skip.contains(term) || !unique.insert(term).inserted { continue }
        if let word = words.vector(for: term) { row.append(encode(word)) }
        if row.count == 17 { break }
    }
    result.append(row)
}
FileHandle.standardOutput.write(try JSONEncoder().encode(result))
