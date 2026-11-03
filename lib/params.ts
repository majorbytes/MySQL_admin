export const decodeParam = (s: string): string => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};
