/** A figure fetch failed — DESIGN.md §9 `E_FIGURE_FETCH`: hard error, never a silent omission. */
export class FigureFetchError extends Error {
  constructor(
    public readonly sectionKey: string,
    public readonly figureId: string,
    public readonly url: string,
    reason: string
  ) {
    super(
      `Figure "${figureId}" in section "${sectionKey}" (${url}) could not be fetched: ${reason}`
    );
    this.name = "FigureFetchError";
  }
}

/** DESIGN.md §9 `E_TOO_MANY_FIGURES`. */
export class TooManyFiguresError extends Error {
  constructor(
    public readonly count: number,
    public readonly max: number
  ) {
    super(`Document has ${count} figures, more than the ${max}-figure cap.`);
    this.name = "TooManyFiguresError";
  }
}
