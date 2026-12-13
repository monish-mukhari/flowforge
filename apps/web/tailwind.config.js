/** @type {import('tailwindcss').Config} */
const color = (name) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./connectors/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      borderRadius: {
        DEFAULT: "2px",
        sm: "2px",
        md: "2px",
        lg: "2px",
        xl: "2px",
        "2xl": "4px",
        "3xl": "4px",
      },
      fontFamily: {
        sans: [
          "var(--font-geist-sans)",
          "Inter",
          "ui-sans-serif",
          "system-ui",
          "sans-serif",
        ],
        mono: ["var(--font-geist-mono)", "ui-monospace", "monospace"],
      },
      colors: Object.fromEntries(
        [
          "background",
          "surface",
          "surface-muted",
          "surface-strong",
          "chrome",
          "foreground",
          "secondary",
          "subtle",
          "border",
          "border-strong",
          "accent",
          "accent-hover",
          "accent-soft",
          "accent-ink",
          "accent-border",
          "accent-foreground",
          "success",
          "success-soft",
          "success-border",
          "danger",
          "danger-soft",
          "danger-border",
          "warning",
          "warning-soft",
          "warning-border",
        ].map((name) => [name, color(name)]),
      ),
    },
  },
  plugins: [],
};
