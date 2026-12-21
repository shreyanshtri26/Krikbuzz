/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        parchment: '#F7F3EB',
        sand: '#EBE3D5',
        'sand-alt': '#EFE9DD',
        sandstone: '#D6CBB9',
        terracotta: '#E05A2B',
        'burnt-orange': '#C2481D',
        pitch: '#2E6F40',
        charcoal: '#1C1E21',
        taupe: '#6B635B',
      },
      fontFamily: {
        display: ['"Space Grotesk"', '"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
        sans: ['"Plus Jakarta Sans"', '"Inter"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(28, 30, 33, 0.04), 0 4px 14px rgba(107, 99, 91, 0.08)',
        elevated: '0 10px 30px rgba(28, 30, 33, 0.08), 0 1px 3px rgba(28, 30, 33, 0.05)',
      },
      keyframes: {
        'live-pulse': {
          '0%, 100%': { opacity: '1', transform: 'scale(1)' },
          '50%': { opacity: '0.45', transform: 'scale(1.18)' },
        },
        'ball-in': {
          '0%': { opacity: '0', transform: 'translateY(-6px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        'live-pulse': 'live-pulse 1.6s ease-in-out infinite',
        'ball-in': 'ball-in 0.25s ease-out',
      },
    },
  },
  plugins: [],
};
