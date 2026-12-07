"""Generate synthetic HEIC fixtures. Requires Pillow and pillow-heif (test tools only)."""
from pathlib import Path
from PIL import Image, ImageDraw
import pillow_heif

pillow_heif.register_heif_opener()
image = Image.new("RGB", (128, 192), "white")
draw = ImageDraw.Draw(image)
draw.rectangle((0, 0, 63, 95), fill=(220, 40, 40))
draw.rectangle((64, 0, 127, 95), fill=(40, 200, 80))
draw.rectangle((0, 96, 63, 191), fill=(40, 80, 220))
draw.rectangle((64, 96, 127, 191), fill=(240, 210, 30))
image.save(Path(__file__).with_name("receipt.heic"), format="HEIF", quality=90)
image.resize((1280, 2560), Image.Resampling.NEAREST).save(
    Path(__file__).with_name("receipt-large.heic"), format="HEIF", quality=90
)
print("Created synthetic 128x192 HEIC fixture (no personal photos).")
