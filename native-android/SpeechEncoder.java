package __PACKAGE__;

import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaFormat;
import android.media.MediaMuxer;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.nio.ByteBuffer;

// Makes speech about eight times smaller, to spare mobile data.
// Keep this file identical in the player and DM apps.
class SpeechEncoder {
  // Returns null if this phone cannot. The caller then sends it uncompressed.
  // The folder holds a file for a moment.
  static byte[] m4a(byte[] pcm, File folder) {
    MediaCodec codec = null;
    MediaMuxer muxer = null;
    File file = null;
    try {
      file = File.createTempFile("speech", ".m4a", folder);
      MediaFormat format = MediaFormat.createAudioFormat("audio/mp4a-latm", SpeechMeter.RATE, 1);
      format.setInteger(MediaFormat.KEY_BIT_RATE, 32000);
      format.setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC);
      format.setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 16384);
      codec = MediaCodec.createEncoderByType("audio/mp4a-latm");
      codec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
      codec.start();
      muxer = new MediaMuxer(file.getPath(), MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
      MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
      int at = 0, track = -1;
      boolean fed = false;
      for (long deadline = System.nanoTime() + 20_000_000_000L; System.nanoTime() < deadline;) {
        if (!fed) {
          int in = codec.dequeueInputBuffer(10000);
          if (in >= 0) {
            ByteBuffer buffer = codec.getInputBuffer(in);
            int n = Math.min(buffer.remaining(), pcm.length - at);
            buffer.put(pcm, at, n);
            fed = at + n == pcm.length;
            codec.queueInputBuffer(in, 0, n, at / 2 * 1000000L / SpeechMeter.RATE, fed ? MediaCodec.BUFFER_FLAG_END_OF_STREAM : 0);
            at += n;
          }
        }
        int out = codec.dequeueOutputBuffer(info, 10000);
        if (out == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
          track = muxer.addTrack(codec.getOutputFormat());
          muxer.start();
        } else if (out >= 0) {
          if (info.size > 0 && track >= 0 && (info.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0)
            muxer.writeSampleData(track, codec.getOutputBuffer(out), info);
          codec.releaseOutputBuffer(out, false);
          if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) {
            muxer.stop();
            ByteArrayOutputStream all = new ByteArrayOutputStream();
            try (FileInputStream in = new FileInputStream(file)) {
              byte[] buffer = new byte[16384];
              for (int n; (n = in.read(buffer)) != -1;) all.write(buffer, 0, n);
            }
            return all.size() > 100 ? all.toByteArray() : null;
          }
        }
      }
      return null;
    } catch (Exception e) {
      return null;
    } finally {
      if (codec != null) codec.release();
      try { if (muxer != null) muxer.release(); } catch (Exception e) { /* it had not started */ }
      if (file != null) file.delete();
    }
  }
}
