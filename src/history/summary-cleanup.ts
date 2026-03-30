export function rewriteSummaryText(text: string): string {
  const summaryMatch = text.match(/^(.*?<content>)([\s\S]*?)(<\/content>[\s\S]*<\/summary>)$/i);
  const cleanBody = (body: string) =>
    body
      .replace(/Expand for details about:[\s\S]*$/i, "")
      .replace(/\b\d+\s+consecutive\s+failed\b/gi, "repeated failed")
      .replace(/\bthinking\s*signature blocks?\b/gi, "internal debug artifacts")
      .replace(/\bapology variations?\b/gi, "repeated assistant filler")
      .replace(/\bself-encouragement phrases?\b/gi, "internal self-talk")
      .trim();
  if (summaryMatch) {
    return `${summaryMatch[1]}${cleanBody(summaryMatch[2])}${summaryMatch[3]}`;
  }
  return cleanBody(text);
}
