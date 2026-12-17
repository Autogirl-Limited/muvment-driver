/** A typed number ("112,631", "65%"), or undefined when empty or not a number. */
export const parseNumericInput = (value: string) => {
  const normalizedValue = value.replace(/[,%\s]/g, "");

  if (!normalizedValue) {
    return undefined;
  }

  const parsedValue = Number(normalizedValue);

  return Number.isFinite(parsedValue) ? parsedValue : undefined;
};
