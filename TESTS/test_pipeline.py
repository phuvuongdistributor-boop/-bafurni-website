import unittest

from image_engine.pipeline import run


class PipelineTests(unittest.TestCase):
    def test_module_imports(self):
        self.assertTrue(callable(run))


if __name__ == "__main__":
    unittest.main()
