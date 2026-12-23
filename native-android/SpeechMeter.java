package __PACKAGE__;

import java.util.Arrays;

// Measures how loud and how high the speech in each quarter of a second is, and
// tells it apart from the background noise. Migration 019 compares these between
// phones to find out who spoke.
// Keep this file identical in the player and DM apps.
class SpeechMeter {
  static final int RATE = 16000, FRAME = RATE / 4;
  private static final int PIECE = FRAME / 10;
  private static final double A = Math.PI * 2 * 200 / RATE; // hum and table knocks below 200 Hz
  private final float[] recent = new float[120];
  // As if two quiet moments came first, so that speech at the very start stands out.
  { recent[0] = recent[1] = -65; }
  private int seen = 2;
  private double x1, x2, y1, y2;

  float level, floor = -60;
  Float tone;
  boolean loud;

  void measure(short[] pcm) {
    // A second-order high-pass filter.
    double cos = Math.cos(A), alpha = Math.sin(A) / 1.414, a0 = 1 + alpha, sum = 0;
    double[] pieces = new double[pcm.length / PIECE];
    for (int i = 0; i < pcm.length; i++) {
      double x = pcm[i] / 32768.0;
      double y = ((1 + cos) / 2 * (x - 2 * x1 + x2) + 2 * cos * y1 - (1 - alpha) * y2) / a0;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      sum += y * y;
      pieces[i / PIECE] += y * y;
    }
    level = decibels(sum / pcm.length);
    // The background shows in the short gaps between words, even when the table
    // never falls silent for a quarter second. Real meetings need this.
    Arrays.sort(pieces);
    recent[seen++ % recent.length] = decibels(pieces[2] / PIECE);
    float[] sorted = Arrays.copyOf(recent, Math.min(seen, recent.length));
    Arrays.sort(sorted);
    floor = Math.max(-85, sorted[sorted.length / 10] + 1);
    loud = level > floor + 10 && level > -75;
    tone = loud ? pitch(pcm) : null;
  }

  private static float decibels(double power) { return (float) Math.max(-96, Math.min(0, 10 * Math.log10(power + 1e-10))); }

  SpeechMeter copy() {
    SpeechMeter copy = new SpeechMeter();
    copy.level = level; copy.floor = floor; copy.tone = tone; copy.loud = loud;
    return copy;
  }

  // In semitones above 55 Hz, or null if there is no clear voice.
  static Float pitch(short[] pcm) {
    float[] x = new float[pcm.length / 2]; // 8 kHz is plenty
    for (int i = 0; i < x.length; i++) x[i] = pcm[2 * i] + pcm[2 * i + 1];
    int window = 500, longest = 128, shortest = 20; // 62 to 400 Hz
    float[] found = new float[3];
    int n = 0;
    for (int part = 0; part < 3; part++) {
      int at = part * (x.length - window - longest) / 2;
      double[] match = new double[longest + 1];
      double best = 0, own = 1;
      for (int i = 0; i < window; i++) own += x[at + i] * x[at + i];
      for (int lag = shortest; lag <= longest; lag++) {
        double same = 0, other = 1;
        for (int i = 0; i < window; i++) { same += x[at + i] * x[at + i + lag]; other += x[at + i + lag] * x[at + i + lag]; }
        match[lag] = same / Math.sqrt(own * other);
        best = Math.max(best, match[lag]);
      }
      if (best < 0.6) continue;
      // The shortest lag that is nearly as good is the voice. Longer ones are its multiples.
      int lag = shortest;
      while (match[lag] < best * 0.9) lag++;
      while (lag < longest && match[lag + 1] > match[lag]) lag++;
      if (lag > shortest) found[n++] = (float) (12 * Math.log(RATE / 2.0 / lag / 55) / Math.log(2));
    }
    if (n < 2) return null;
    Arrays.sort(found, 0, n);
    return n == 3 ? found[1] : (found[0] + found[1]) / 2;
  }
}
