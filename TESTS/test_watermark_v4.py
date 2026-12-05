import unittest

from image_engine.watermark_detection import validate_v4


class WatermarkTests(unittest.TestCase):
    def test_locked_values(self):
        validate_v4({"text":"0929.878.666", "opacity":0.08, "rotationDegrees":-50, "fontWeight":600, "fontColor":"#555555", "fontSizeRatio":0.056, "repeat":1, "position":"exact image center"})


if __name__ == "__main__":
    unittest.main()
