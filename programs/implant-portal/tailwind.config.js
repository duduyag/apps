/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['Heebo', 'Arial', 'sans-serif'] },
      colors: { brand: { 50: '#eef5fc', 100: '#d6e7f7', 500: '#1f6fb5', 600: '#175e9c', 700: '#0f4c81' } }
    }
  },
  plugins: []
};
