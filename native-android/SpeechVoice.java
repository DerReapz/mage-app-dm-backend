package __PACKAGE__;

import java.util.Arrays;

// Describes how a quarter of a second sounds, apart from how loud it is, in 12
// numbers. They differ from person to person and hardly depend on the words.
// Migration 020 compares them to tell people apart when loudness alone cannot, such
// as with every phone in the middle of the table.
// Keep this file identical in the player and DM apps.
class SpeechVoice {
  static final int NUMBERS = 12;
  private static final int BANDS = 20, SIZE = 512, STEP = 200; // samples
  // How much each band, from low to high, adds to each number. Worked out so that a
  // number strays by about 1 while one person talks and by as much as possible
  // between people, with recordings of 127 people around meeting tables (the AMI
  // corpus and Microsoft's NOTSOFAR-1, both CC BY 4.0). See supabase/TRANSCRIPTS.md.
  private static final float[][] MIX = {
    { -.028f, .019f, -.037f, .032f, .011f, -.033f, -.008f, -.007f, .023f, -.005f, -.020f, .023f, .021f, -.113f, .211f, -.059f, -.004f, -.069f, -.084f, .128f },
    { .029f, .013f, .023f, .051f, .026f, .002f, -.022f, -.050f, .021f, -.012f, -.006f, -.022f, .062f, -.052f, .019f, -.077f, -.096f, .033f, .040f, .019f },
    { .048f, -.136f, .021f, .014f, .065f, .031f, -.036f, -.024f, -.016f, -.020f, .056f, -.056f, .113f, -.040f, -.086f, .081f, -.016f, -.015f, -.060f, .077f },
    { .097f, .015f, -.040f, -.002f, .023f, -.002f, -.007f, -.015f, .008f, .009f, .022f, -.060f, -.029f, -.118f, .012f, .038f, .074f, -.006f, -.083f, .063f },
    { -.097f, .112f, .028f, -.046f, .036f, .009f, -.010f, .001f, .014f, 0, .018f, -.108f, -.013f, .112f, -.115f, .125f, -.051f, -.054f, -.019f, .056f },
    { .124f, -.030f, -.039f, -.043f, -.057f, -.022f, .078f, .002f, -.002f, .037f, -.035f, -.054f, .097f, .042f, -.043f, .010f, -.044f, -.034f, -.018f, .031f },
    { -.039f, -.044f, .091f, .014f, -.092f, -.060f, .083f, .025f, .022f, -.001f, .022f, -.040f, .125f, -.134f, -.029f, .049f, .021f, -.060f, .063f, -.015f },
    { -.079f, .119f, -.080f, -.046f, -.017f, .056f, .047f, -.046f, .047f, -.049f, .050f, -.009f, .077f, -.082f, -.015f, .036f, -.104f, .157f, -.121f, .059f },
    { -.007f, -.056f, .109f, -.096f, -.050f, .145f, -.055f, .020f, -.013f, .022f, -.048f, .132f, -.102f, .047f, -.029f, -.077f, .072f, -.074f, -.039f, .099f },
    { .027f, -.111f, .113f, .018f, -.109f, .085f, -.066f, .026f, .040f, -.044f, .046f, -.109f, .023f, .028f, .049f, .005f, -.084f, .164f, -.156f, .053f },
    { -.031f, .048f, .068f, -.095f, .120f, -.088f, -.022f, .040f, -.022f, 0, -.048f, -.010f, .116f, -.033f, .004f, -.097f, .103f, .026f, -.110f, .030f },
    { -.007f, .003f, -.060f, .048f, .050f, -.175f, .082f, .056f, -.003f, -.010f, .067f, -.005f, -.066f, .102f, -.061f, -.061f, .001f, .048f, -.097f, .090f },
  };
  private static final float[] WINDOW = new float[SIZE], COS = new float[SIZE / 2], SIN = new float[SIZE / 2];
  private static final float[][] BAND = new float[BANDS][SIZE / 2 + 1];
  static {
    for (int i = 0; i < SIZE; i++) WINDOW[i] = (float) (0.5 - 0.5 * Math.cos(2 * Math.PI * i / SIZE));
    for (int i = 0; i < SIZE / 2; i++) { COS[i] = (float) Math.cos(2 * Math.PI * i / SIZE); SIN[i] = (float) -Math.sin(2 * Math.PI * i / SIZE); }
    // Overlapping bands from 150 to 7000 Hz, as far apart as they sound to people.
    double low = pitch(150), step = (pitch(7000) - low) / (BANDS + 1);
    for (int b = 0; b < BANDS; b++) {
      double from = hertz(low + b * step), top = hertz(low + (b + 1) * step), to = hertz(low + (b + 2) * step), sum = 0;
      for (int k = 0; k <= SIZE / 2; k++) {
        double hz = k * (double) SpeechMeter.RATE / SIZE;
        BAND[b][k] = (float) Math.max(0, Math.min((hz - from) / (top - from), (to - hz) / (to - top)));
        sum += BAND[b][k];
      }
      for (int k = 0; k <= SIZE / 2; k++) BAND[b][k] /= sum;
    }
  }
  private static double pitch(double hz) { return 2595 * Math.log10(1 + hz / 700); }
  private static double hertz(double pitch) { return 700 * (Math.pow(10, pitch / 2595) - 1); }

  private final short[] all = new short[SIZE - STEP + SpeechMeter.FRAME]; // with the end of the quarter second before
  private final float[][] recent = new float[240][]; // a minute
  private int seen;

  // One letter for each number, from 40 to 120, where 80 is zero and 6 is one step.
  String describe(short[] pcm) {
    System.arraycopy(all, SpeechMeter.FRAME, all, 0, SIZE - STEP);
    System.arraycopy(pcm, 0, all, SIZE - STEP, pcm.length);
    float[] strength = new float[BANDS], re = new float[SIZE], im = new float[SIZE];
    for (int at = 0; at + SIZE <= all.length; at += STEP) {
      for (int i = 0; i < SIZE; i++) { re[i] = all[at + i] / 32768f * WINDOW[i]; im[i] = 0; }
      transform(re, im);
      for (int k = 0; k <= SIZE / 2; k++) re[k] = re[k] * re[k] + im[k] * im[k];
      for (int b = 0; b < BANDS; b++) for (int k = 0; k <= SIZE / 2; k++) strength[b] += BAND[b][k] * re[k];
    }
    recent[seen++ % recent.length] = strength;
    double[] decibels = new double[BANDS];
    for (int b = 0; b < BANDS; b++) decibels[b] = 10 * Math.log10(Math.max(strength[b] - background(b), 0.1 * strength[b]) + 1e-11);
    char[] letters = new char[NUMBERS];
    for (int i = 0; i < NUMBERS; i++) {
      double sum = 0;
      for (int b = 0; b < BANDS; b++) sum += MIX[i][b] * decibels[b];
      letters[i] = (char) Math.max(40, Math.min(120, 80 + Math.round(6 * sum)));
    }
    return new String(letters);
  }

  // What this band seldom falls below, such as the hum of a fan.
  private float background(int band) {
    int n = Math.min(seen, recent.length);
    if (n < 20) return 0;
    float[] sorted = new float[n];
    for (int i = 0; i < n; i++) sorted[i] = recent[i][band];
    Arrays.sort(sorted);
    return sorted[n / 20] * 1.3f;
  }

  // The Fourier transform, which shows how strong each frequency is.
  static void transform(float[] re, float[] im) {
    int n = re.length;
    for (int i = 1, j = 0; i < n; i++) {
      int bit = n >> 1;
      for (; (j & bit) != 0; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { float r = re[i], m = im[i]; re[i] = re[j]; im[i] = im[j]; re[j] = r; im[j] = m; }
    }
    for (int half = 1; half < n; half *= 2) {
      for (int from = 0; from < n; from += half * 2) {
        for (int k = 0, turn = 0; k < half; k++, turn += n / half / 2) {
          int a = from + k, b = a + half;
          float r = re[b] * COS[turn] - im[b] * SIN[turn], m = re[b] * SIN[turn] + im[b] * COS[turn];
          re[b] = re[a] - r; im[b] = im[a] - m; re[a] += r; im[a] += m;
        }
      }
    }
  }
}
