import unittest

from invoice import subtotal


class Subtotal(unittest.TestCase):
    def test_multiplies_quantity_by_price(self):
        self.assertEqual(subtotal([{"name": "Pen", "quantity": 3, "price_cents": 150}]), 450)

    def test_adds_every_item(self):
        items = [
            {"name": "Pen", "quantity": 3, "price_cents": 150},
            {"name": "Pad", "quantity": 1, "price_cents": 499},
        ]
        self.assertEqual(subtotal(items), 949)

    def test_empty_invoice_is_zero(self):
        self.assertEqual(subtotal([]), 0)
