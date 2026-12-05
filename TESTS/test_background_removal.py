import unittest

from image_engine.background_removal import requires_model_review


class BackgroundRemovalTests(unittest.TestCase):
    def test_model_fails_closed(self):
        self.assertIn("MANUAL_REVIEW", requires_model_review("BiRefNet"))


if __name__ == "__main__":
    unittest.main()
