/**
 * Phaser hands an image to the graphics card as soon as its file has arrived, and the browser then unpacks it on
 * the spot: every picture stopped the game for a moment, and the map loads over a hundred. Here each image file is
 * unpacked beside the game first, so handing it over is only a copy.
 */
import Phaser from 'phaser';

type ImageFile = { data: HTMLImageElement; loader: unknown; onProcess: () => void };

/** Pixels from which unpacking on the spot is long enough to be felt. */
const WORTH_IT = 512 * 512;

// Tests stand in for Phaser with less than the whole of it.
const proto = (Phaser as Partial<typeof Phaser>).Loader?.FileTypes?.ImageFile?.prototype as
  ImageFile | undefined;

if (proto) {
  const process = proto.onProcess;
  proto.onProcess = function (this: ImageFile) {
    process.call(this);
    const img = this.data;
    const arrived = img.onload;
    if (!arrived || typeof img.decode !== 'function') return;
    img.onload = (e) => {
      // `decode` answers a frame or more later: on a slow phone a hundred small pictures would wait longer than
      // unpacking them takes.
      if (img.naturalWidth * img.naturalHeight < WORTH_IT) {
        arrived.call(img, e);
        return;
      }
      // A picture the browser cannot unpack early still goes the old way.
      const go = () => {
        if (this.loader) arrived.call(img, e);
      };
      img.decode().then(go, go);
    };
  };
}
