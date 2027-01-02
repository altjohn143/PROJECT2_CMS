import { Schema, model } from "mongoose";
import { defaults, parseRules } from "../src/scrubber.js";

const Book = model("ScrubberDictionary", new Schema({
  _id: String, version: Number, entries: String, updatedBy: Schema.Types.ObjectId,
}, { timestamps: true }));

export async function dictionary() {
  const book = await Book.findById("newsroom").lean();
  return {version: book?.version ?? 0, rules: parseRules(book?.entries ?? defaults)};
}

export async function replaceDictionary(entries: string, version: number, actor: string) {
  try {
    return await Book.findOneAndUpdate({_id: "newsroom", version},
      {entries, updatedBy: actor, $inc: {version: 1}}, {upsert: version === 0, new: true});
  } catch (err: any) {
    if (err.code === 11000) return null;
    throw err;
  }
}
