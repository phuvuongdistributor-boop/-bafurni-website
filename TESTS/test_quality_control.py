import unittest

from image_engine.quality_control import evaluate


class QualityControlTests(unittest.TestCase):
    def test_text_residue_review(self):
        result = evaluate(source={}, output={"width": 600, "height": 600}, text_residue="THIRD_PARTY_TEXT_OR_WATERMARK_REVIEW", exact_variant=True)
        self.assertEqual(result["status"], "MANUAL_REVIEW")


if __name__ == "__main__":
    unittest.main()
