import unittest

from invoice import total

ITEMS = [{"name": "Pad", "quantity": 1, "price_cents": 499}]


class Total(unittest.TestCase):
    def test_adds_tax(self):
        self.assertEqual(total([{"name": "Pen", "quantity": 2, "price_cents": 500}], 10), 1100)

    def test_rounds_tax_down(self):
        # 10% of 499 is 49.9 cents, so the tax is 49.
        self.assertEqual(total(ITEMS, 10), 548)

    def test_zero_tax(self):
        self.assertEqual(total(ITEMS, 0), 499)
