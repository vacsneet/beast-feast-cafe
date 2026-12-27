import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          DEFAULT: "#4A1D6B",
          dark: "#2D1042",
          light: "#7E57C2",
          soft: "#EFEAF6",
        },
        canvas: "#F8F5F0",
        surface: "#FFFFFF",
        ink: {
          DEFAULT: "#1E1B24",
          muted: "#645E6E",
        },
        positive: "#1E7F4F",
        alert: "#C0392B",
        line: "#E8E1D9",
      },
      fontFamily: {
        sans: [
          "system-ui",
          "-apple-system",
          "BlinkMacSystemFont",
          "Segoe UI",
          "Roboto",
          "Helvetica",
          "Arial",
          "sans-serif",
        ],
      },
    },
  },
  plugins: [],
};

export default config;
