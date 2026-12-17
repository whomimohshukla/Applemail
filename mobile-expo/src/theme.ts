/**
 * ApplyEmail design tokens — the same palette as the web app.
 * Cream canvas, ink type, sage primary, orange accent, gold highlights.
 * No blue, no gradients.
 */
export const colors = {
  canvas: "#F6F3EC",
  canvasDeep: "#EEEAE0",
  surface: "#FFFFFF",
  surfaceMuted: "#FAF8F2",
  surfaceSunken: "#F1EDE3",

  ink: "#14120D",
  inkSoft: "#2A261E",
  text: "#33302A",
  textMuted: "#6C6759",
  textFaint: "#98927F",
  textOnDark: "#FCFAF4",

  line: "#E3DDCE",
  lineSoft: "#EDE8DB",

  sage: "#A4B885",
  sageDeep: "#5B6E43",
  sageDark: "#3F4E2E",
  sageSoft: "#EFF3E7",
  sageWash: "#F6F8F0",
  sageInk: "#334027",
  sageBright: "#CFE0B0",

  orange: "#F4976C",
  orangeDeep: "#B85E36",
  orangeSoft: "#FDEDE4",

  gold: "#FBE8A6",
  goldSoft: "#FFFBEC",
  goldDeep: "#D8B65B",
  goldInk: "#75561B",

  danger: "#AC3F2B",
  dangerSoft: "#FBEAE4",
  success: "#485C31",
  successSoft: "#F1F7E6",

  dark: "#14120D",
  darkElevated: "#201D17",
  darkLine: "rgba(255,255,255,0.12)",
  darkText: "rgba(255,255,255,0.66)"
} as const;

export const radius = {
  xs: 8,
  sm: 11,
  md: 16,
  lg: 20,
  xl: 26,
  xxl: 32,
  pill: 999
} as const;

export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
  xxxl: 40
} as const;

export const type = {
  /** Georgia / serif used by the wordmark and editorial headings. */
  serif: undefined as string | undefined,
  size: {
    xs: 10.5,
    sm: 12.5,
    base: 14.5,
    md: 15.5,
    lg: 17,
    xl: 22,
    xxl: 28,
    display: 34
  },
  /** Tight tracking on large type keeps headlines from looking loose. */
  tracking: {
    display: -1,
    title: -0.7,
    headline: -0.35,
    body: -0.05
  }
} as const;

export const shadow = {
  card: {
    shadowColor: "#2A2419",
    shadowOpacity: 0.07,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 2
  },
  lift: {
    shadowColor: "#2A2419",
    shadowOpacity: 0.1,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 14 },
    elevation: 5
  },
  float: {
    shadowColor: "#211C13",
    shadowOpacity: 0.16,
    shadowRadius: 32,
    shadowOffset: { width: 0, height: 18 },
    elevation: 12
  },
  up: {
    shadowColor: "#211C13",
    shadowOpacity: 0.06,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: -6 },
    elevation: 8
  },
  soft: {
    shadowColor: "#2A2419",
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 1
  }
} as const;
