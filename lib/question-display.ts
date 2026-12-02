// Display-only tidying of extracted question text, for the mock exam pages. The stored text never changes; this only fixes
// how common extraction gaps read on screen. Pure, so the server and tests share it.

// Words after which a lone capital letter is a label ("Part B answers", "option C is"), never a split word.
const LABEL_WORDS = new Set(["part", "parts", "option", "options", "choice", "question", "questions", "section", "case", "table", "figure", "fig", "step", "type", "class", "grade", "level", "point", "points", "node", "nodes", "set", "vector", "matrix", "list", "and", "or", "of", "to", "from", "plan", "group", "team", "player", "person", "student", "company", "firm", "bank", "country", "project", "program", "process", "machine", "server", "host", "router", "switch", "column", "row", "phase", "stage", "item", "exhibit", "appendix", "chapter", "unit", "problem", "exercise", "model", "scenario", "version"]);

// Common words that follow a lone capital label ("C and D", "B is larger"): never joined to it.
const FOLLOWING_WORDS = new Set(["and", "or", "is", "are", "was", "were", "be", "been", "to", "of", "in", "on", "at", "by", "as", "if", "so", "the", "has", "have", "had", "for", "with", "then", "than", "not", "can", "may", "must", "will", "would", "should", "could", "does", "did", "do", "its", "into", "from", "that", "which", "who", "where", "when", "while", "but", "nor", "yet", "an", "it", "we", "you", "they", "he", "she", "this", "these", "those", "only", "also", "each", "all", "both", "gets", "wins", "pays", "owns", "takes", "sends", "receives"]);

// "L oans" → "Loans": a capital letter (not A or I, which are words on their own) split by one space from the lower-case
// rest of its word. Left alone after a label word, before a common word, and when the capital is part of a longer word or follows a letter.
function joinSplitCapitals(line: string) {
  return line.replace(/(^|[^A-Za-z])([B-HJ-Z]) ([a-z]{2,})/g, (match, before: string, capital: string, rest: string, offset: number) => {
    const previous = line.slice(0, offset + before.length).match(/([A-Za-z]+)\W*$/)?.[1]?.toLowerCase();
    const labelled = (previous && LABEL_WORDS.has(previous)) || FOLLOWING_WORDS.has(rest);
    return labelled ? match : `${before}${capital}${rest}`;
  });
}

// "2 ?" → "2?": spaces before closing punctuation. An ellipsis or a decimal like ".5" after a space is left alone.
function removeSpaceBeforePunctuation(line: string) {
  return line.replace(/(\S)[ \t]+([?!,;:]|\.(?![.\d]))(?=\s|$)/g, "$1$2");
}

// Option markers of one style: "A)", "(a)", "a." (letters a to h).
const OPTION_STYLES: Array<{ marker: (letter: string) => string; letters: string }> = [
  { marker: letter => `${letter}\\)`, letters: "ABCDEFGH" },
  { marker: letter => `${letter}\\)`, letters: "abcdefgh" },
  { marker: letter => `\\(${letter}\\)`, letters: "ABCDEFGH" },
  { marker: letter => `\\(${letter}\\)`, letters: "abcdefgh" },
  { marker: letter => `${letter}\\.`, letters: "ABCDEFGH" },
  { marker: letter => `${letter}\\.`, letters: "abcdefgh" },
];

// Puts each option on its own line, but only when the text has the first two options of one style (A) and B), or (a) and
// (b)...), so a lone "a." in a sentence is never split off.
function splitOptions(text: string) {
  let result = text;
  for (const style of OPTION_STYLES) {
    const at = (letter: string) => new RegExp(`(^|\\s)${style.marker(letter)}(?=\\s)`);
    if (!at(style.letters[0]).test(result) || !at(style.letters[1]).test(result)) continue;
    for (const letter of style.letters) {
      result = result.replace(new RegExp(`[ \\t]+(${style.marker(letter)})(?=\\s)`, "g"), "\n$1");
    }
  }
  return result;
}

export function tidyQuestionText(text: string) {
  const lines = splitOptions(text).split("\n").map(line => removeSpaceBeforePunctuation(joinSplitCapitals(line)));
  return lines.join("\n");
}
