import type { el } from "./el";

/** The shape of a translation file: same keys as el.ts; strings stay strings, functions keep their parameters. */
type Shape<T> = {
  [K in keyof T]: T[K] extends string ? string : T[K] extends (...args: infer A) => string ? (...args: A) => string : Shape<T[K]>;
};

export type Messages = Shape<typeof el>;
export type Locale = "el" | "en";
