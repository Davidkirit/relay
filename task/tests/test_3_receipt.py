import unittest

from invoice import receipt

ITEMS = [
    {"name": "Pen", "quantity": 3, "price_cents": 150},
    {"name": "Pad", "quantity": 1, "price_cents": 499},
]


class Receipt(unittest.TestCase):
    def test_one_line_per_item_then_total(self):
        lines = receipt(ITEMS, 10).splitlines()
        self.assertEqual(len(lines), 3)
        self.assertIn("Pen", lines[0])
        self.assertIn("$4.50", lines[0])
        self.assertIn("Pad", lines[1])
        self.assertIn("$4.99", lines[1])

    def test_total_line_includes_tax(self):
        last = receipt(ITEMS, 10).splitlines()[-1]
        self.assertTrue(last.startswith("TOTAL"))
        self.assertTrue(last.endswith("$10.43"))

    def test_empty_invoice(self):
        self.assertEqual(receipt([], 10).splitlines(), ["TOTAL $0.00"])
