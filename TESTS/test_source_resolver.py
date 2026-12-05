import unittest
from pathlib import Path

from image_engine.source_resolver import resolve_local


class SourceResolverTests(unittest.TestCase):
    def test_exact_sku_only(self):
        with self.subTest("missing exact path returns None"):
            self.assertIsNone(resolve_local("NO_SUCH_SKU", [Path(".")], "TEST"))


if __name__ == "__main__":
    unittest.main()
