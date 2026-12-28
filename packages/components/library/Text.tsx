export function Text({ text }: { text: string }) {
  return text
    .split(/\n{2,}/)
    .map((paragraph, index) => <p key={index}>{paragraph}</p>);
}
