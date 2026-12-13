/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Inter", "-apple-system", "BlinkMacSystemFont", "SF Pro Text", "system-ui", "sans-serif"],
        display: ["Inter", "-apple-system", "SF Pro Display", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
      colors: {
        porcelain: "#F8F9FB",
        ink: { DEFAULT: "#0B1220", soft: "#425466", mute: "#8792A2" },
        hair: "#E5E7EB",
        profit: { DEFAULT: "#22c55e", soft: "rgba(34, 197, 94, 0.12)" },
        loss: { DEFAULT: "#ef4444", soft: "rgba(239, 68, 68, 0.12)" },
        omnios: {
          bg: "#0d0e11",
          sidebar: "#0a0b0e",
          card: "#14161b",
          active: "#1b1e26",
          border: "#22252d",
          cyan: "#38bdf8",
          emerald: "#22c55e",
        },
      },
      letterSpacing: { display: "-0.035em", tightish: "-0.015em" },
      boxShadow: {
        card: "0 1px 2px rgba(0,0,0,0.04)",
        float: "0 4px 16px -4px rgba(0,0,0,0.12)",
      },
    },
  },
  plugins: [],
};
