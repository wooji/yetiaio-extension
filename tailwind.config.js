/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/**/*.{ts,tsx,html}'],
  theme: {
    extend: {
      colors: {
        yeti: {
          blue: '#1a73e8',
          dark: '#1e1e2e',
          panel: '#2a2a3e',
          border: '#3a3a5e',
        },
      },
      fontSize: {
        '2xs': '0.65rem',
      },
    },
  },
  plugins: [],
};
