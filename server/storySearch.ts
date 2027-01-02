// Match the text printed in the story list, including punctuation.
export function storySearchConditions(query: string) {
  const literal = query.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const contains = { $regex: literal, $options: "i" };

  return [
    { publicId: contains },
    { headline: contains },
    { "reporter.name": contains },
  ];
}
