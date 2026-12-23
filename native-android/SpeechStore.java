package __PACKAGE__;

import java.io.File;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

// Holds speech on this phone until it has been sent, in files of ten seconds.
// Keep this file identical in the player and DM apps.
class SpeechStore {
  private static final int PER_FILE = 40, BYTES = SpeechMeter.FRAME * 2;
  private static final int MOST = 1800; // files, about 5 hours of speech
  final File folder;

  SpeechStore(File folder) { this.folder = folder; folder.mkdirs(); }

  private File file(long block) { return new File(folder, block + ".pcm"); }

  synchronized void put(long frame, short[] pcm) throws IOException {
    ByteBuffer bytes = ByteBuffer.allocate(BYTES).order(ByteOrder.LITTLE_ENDIAN);
    bytes.asShortBuffer().put(pcm);
    File file = file(frame / PER_FILE);
    boolean fresh = !file.exists();
    try (RandomAccessFile out = new RandomAccessFile(file, "rw")) {
      out.seek(frame % PER_FILE * BYTES);
      out.write(bytes.array());
    }
    if (fresh) {
      long[] blocks = blocks();
      for (int i = 0; i < blocks.length - MOST; i++) file(blocks[i]).delete();
    }
  }

  synchronized boolean has(long from, long to) {
    for (long block = from / PER_FILE; block <= to / PER_FILE; block++) if (file(block).exists()) return true;
    return false;
  }

  // Frames that were too quiet to keep come back as silence.
  synchronized byte[] get(long from, long to) throws IOException {
    byte[] all = new byte[(int) (to - from + 1) * BYTES];
    for (long frame = from; frame <= to; frame++) {
      File file = file(frame / PER_FILE);
      long at = frame % PER_FILE * BYTES;
      if (file.length() < at + BYTES) continue;
      try (RandomAccessFile in = new RandomAccessFile(file, "r")) {
        in.seek(at);
        in.readFully(all, (int) (frame - from) * BYTES, BYTES);
      }
    }
    return all;
  }

  private long[] blocks() {
    String[] names = folder.list((dir, name) -> name.matches("\\d+\\.pcm"));
    if (names == null) return new long[0];
    long[] blocks = new long[names.length];
    for (int i = 0; i < names.length; i++) blocks[i] = Long.parseLong(names[i].replace(".pcm", ""));
    java.util.Arrays.sort(blocks);
    return blocks;
  }

  synchronized void deleteBefore(long frame) {
    for (long block : blocks()) if ((block + 1) * PER_FILE <= frame) file(block).delete();
  }

  synchronized void clear() {
    File[] files = folder.listFiles();
    if (files != null) for (File file : files) file.delete();
    folder.delete();
  }
}
