import { Storage } from "nsh";

/** Where the writer stopped in a book on this Mac: the chapter and the caret in its text. */
export interface Place {
  readonly chapter: string;
  readonly caret: number;
}

const key = (book: string) => `place:${book}`;

export async function readPlace(book: string): Promise<Place | undefined> {
  const raw = await Storage.getItem(key(book));
  if (raw === null) return undefined;
  try {
    const place = JSON.parse(raw) as Partial<Place>;
    return typeof place.chapter === "string" && typeof place.caret === "number"
      ? { chapter: place.chapter, caret: place.caret }
      : undefined;
  } catch {
    return undefined;
  }
}

export const writePlace = (book: string, place: Place) =>
  Storage.setItem(key(book), JSON.stringify(place));
