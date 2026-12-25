// ==========================================================================
// ToolTari Utility Engine - Standalone Developers & Text Calculators
// Runs client-side in-browser. Zero server communication.
// ==========================================================================

(function() {
  'use strict';

  const UtilityEngine = {
    // Select uniformly with Web Crypto and fail closed if secure randomness is unavailable.
    generatePassword(length = 16, config = {}) {
      const types = [
        ['ABCDEFGHIJKLMNOPQRSTUVWXYZ', config.upper ?? config.uppercase ?? true],
        ['abcdefghijklmnopqrstuvwxyz', config.lower ?? config.lowercase ?? true],
        ['0123456789', config.nums ?? config.numbers ?? true],
        ['!@#$%^&*()_+-=[]{}|;:,.<>?', config.symbols ?? true]
      ].filter(([, enabled]) => enabled).map(([chars]) => chars);
      if (!Number.isInteger(length) || length < 6 || length > 128) {
        throw new Error('Choose a whole password length between 6 and 128.');
      }
      if (!types.length) throw new Error('Select at least one character type.');
      if (!window.crypto?.getRandomValues) {
        throw new Error('Secure random generation is not available in this browser.');
      }
      const draws = new Uint8Array(256);
      let offset = draws.length;
      const chooseIndex = (count) => {
        const ceiling = Math.floor(256 / count) * count;
        while (true) {
          if (offset === draws.length) {
            window.crypto.getRandomValues(draws);
            offset = 0;
          }
          if (draws[offset] < ceiling) return draws[offset++] % count;
          offset++;
        }
      };
      const all = types.join('');
      const chars = types.map(set => set[chooseIndex(set.length)]);
      while (chars.length < length) chars.push(all[chooseIndex(all.length)]);
      for (let i = chars.length - 1; i > 0; i--) {
        const j = chooseIndex(i + 1);
        [chars[i], chars[j]] = [chars[j], chars[i]];
      }
      return chars.join('');
    },

    // Password Strength Evaluator
    checkStrength(password) {
      let score = 0;
      if (!password) return { score: 0, text: 'Empty', color: '#cbd5e1' };

      if (password.length >= 8) score++;
      if (password.length >= 14) score++;
      if (/[A-Z]/.test(password)) score++;
      if (/[a-z]/.test(password)) score++;
      if (/[0-9]/.test(password)) score++;
      if (/[^A-Za-z0-9]/.test(password)) score++;

      const levels = [
        { text: 'Too Weak', color: '#ef4444' },
        { text: 'Weak', color: '#f97316' },
        { text: 'Fair', color: '#eab308' },
        { text: 'Good', color: '#84cc16' },
        { text: 'Strong', color: '#22c55e' },
        { text: 'Super Secure', color: '#10b981' }
      ];

      return levels[Math.min(5, score)];
    },

    // 2. BASE64 ENCODING AND DECODING
    base64Encode(text) {
      try {
        return btoa(Array.from(new TextEncoder().encode(text), value => String.fromCharCode(value)).join(''));
      } catch (err) {
        throw new Error('Base64 encoding failed: content contains invalid bytes.');
      }
    },

    base64Decode(encodedText) {
      try {
        return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(encodedText), value => value.charCodeAt(0)));
      } catch (err) {
        throw new Error('Invalid Base64 string sequence.');
      }
    },

    // 3. QR CODE GENERATION
    async generateQRCode(text, canvasElement, options = {}) {
      if (typeof window.QRCode === 'undefined') {
        throw new Error('QR code script has not finished loading.');
      }

      const config = {
        text: text,
        width: options.width || 256,
        height: options.height || 256,
        colorDark: options.colorDark || "#000000",
        colorLight: options.colorLight || "#ffffff",
        correctLevel: window.QRCode.CorrectLevel.H
      };

      // Clear container and create new QR canvas
      canvasElement.replaceChildren();

      return new Promise((resolve) => {
        new window.QRCode(canvasElement, config);
        // Wait slightly for canvas generation
        setTimeout(() => {
          resolve(true);
        }, 100);
      });
    },

    // 4. TEXT CASE CONVERSION
    convertCase(text, style) {
      switch (style) {
        case 'upper':
          return text.toUpperCase();
        case 'lower':
          return text.toLowerCase();
        case 'title':
          return text.toLowerCase().replace(/\b\w/g, s => s.toUpperCase());
        case 'sentence':
          if (!text) return '';
          return text.toLowerCase().replace(/(^\s*|[.!?]\s+)([a-z])/g, s => s.toUpperCase());
        case 'inverse':
          return text.split('').map(c => c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase()).join('');
        default:
          return text;
      }
    },

    // 5. DETAILED WORD COUNTER
    analyzeText(text) {
      const charCount = text.length;
      const charNoSpaces = text.replace(/\s/g, '').length;

      const wordsArray = text.trim() === '' ? [] : text.trim().split(/\s+/);
      const wordCount = wordsArray.length;

      const linesArray = text === '' ? [] : text.split(/\r\n|\r|\n/);
      const lineCount = linesArray.length;

      const sentencesArray = text === '' ? [] : text.split(/[.!?]+/).filter(s => s.trim().length > 0);
      const sentenceCount = sentencesArray.length;

      const paragraphsArray = text === '' ? [] : text.split(/\n\s*\n/).filter(p => p.trim().length > 0);
      const paragraphCount = paragraphsArray.length;

      // Estimate reading time: average adult reads at ~200 WPM
      const readingTimeMinutes = Math.ceil(wordCount / 200);

      return {
        characters: charCount,
        charactersNoSpaces: charNoSpaces,
        words: wordCount,
        lines: lineCount,
        sentences: sentenceCount,
        paragraphs: paragraphCount,
        readingTime: readingTimeMinutes
      };
    }
  };

  window.ToolTariUtilityEngine = UtilityEngine;
})();
