import type { Config } from "tailwindcss";

// A palette color from its channel variable in globals.css, so opacity modifiers (/25) work
const ch = (name: string) => `rgb(var(--${name}-rgb) / <alpha-value>)`;

export default {
  content: [
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        inter: ["Inter", "sans-serif"],
      },
      boxShadow: {
        small: "var(--shadow-sm)",
        medium: "var(--shadow-md)",
        large: "var(--shadow-lg)",
      },
      padding: {
        page: "var(--padding-page)",
        gutter: "var(--page-gutter)",
      },
      // What is left of the screen under the site navigation
      height: { page: "calc(100dvh - var(--nav-h))" },
      minHeight: { page: "calc(100dvh - var(--nav-h))" },
      colors: {
        lms: {
          white: ch("white"),
          purple: { 500: ch("purple-500"), 600: ch("purple-600") },
          black: {
            600: ch("black-600"),
            500: ch("black-500"),
            400: ch("black-400"),
            300: ch("black-300"),
            200: ch("black-200"),
            100: ch("black-100"),
          },
          green: "#2FB359",
        },
      },
      screens: {
        xs: "375px", // Extra small screens (e.g., small mobile devices)
        sm: "640px", // Small screens (e.g., large mobile devices)
        md: "768px", // Medium screens (e.g., tablets)
        lg: "1024px", // Large screens (e.g., laptops)
        xl: "1280px", // Extra large screens (e.g., desktops)
        "2xl": "1536px", // Larger desktops & high-res monitors
      },
    },
  },
  important: true,
  plugins: [],
} satisfies Config;
