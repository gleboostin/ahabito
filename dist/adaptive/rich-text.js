export const COURSE_AUDIO_PATH = /^\/media\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.(?:mp3|m4a|ogg|opus|wav|aac|webm)$/;
export const COURSE_HTTPS_AUDIO_URL = /^https:\/\/[^@/\\\s?#]+(?:[/?#][^\\\s]*)?$/;

export function isCourseAudioSource(value) {
  if (typeof value !== 'string' || value.length > 2048 || /[\s\\]/.test(value)) return false;
  if (COURSE_AUDIO_PATH.test(value)) return true;
  if (!COURSE_HTTPS_AUDIO_URL.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !!url.hostname && !url.username && !url.password;
  } catch { return false; }
}

const delimiters = [['\\(', '\\)', false], ['\\[', '\\]', true], ['$$', '$$', true], ['$', '$', false]];

function closingPosition(text, start, close) {
  let braces = 0;
  for (let end = start; end < text.length; end++) {
    if (!braces && text.startsWith(close, end) && (close !== '$' || text[end + 1] !== '$')) return end;
    if (text[end] === '\\') { end++; continue; }
    if (text[end] === '{') braces++;
    if (text[end] === '}') braces = Math.max(0, braces - 1);
  }
  return -1;
}

/** Split trusted course text into React text and delimited TeX, with no HTML interpolation. */
export function splitCourseMath(text) {
  const parts = [];
  let plain = '';
  for (let i = 0; i < text.length;) {
    const delimiter = delimiters.find(([open]) => text.startsWith(open, i));
    if (delimiter) {
      const [open, close, display] = delimiter;
      const start = i + open.length;
      const end = closingPosition(text, start, close);
      if (end > start) {
        if (plain) parts.push({ text: plain });
        parts.push({ math: text.slice(start, end), display });
        plain = '';
        i = end + close.length;
        continue;
      }
      plain += open;
      i = start;
    } else if (text[i] === '\\' && (text[i + 1] === '$' || text[i + 1] === '\\')) {
      plain += text[i + 1];
      i += 2;
    } else plain += text[i++];
  }
  if (plain) parts.push({ text: plain });
  return parts;
}
