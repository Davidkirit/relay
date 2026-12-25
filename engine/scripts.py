"""The prewritten work of the two scripted agents. No AI model is involved."""

AGENT_A = [
    '''def subtotal(items):
    return sum(item["quantity"] * item["price_cents"] for item in items)
''',
    '''def total(items, tax_percent):
    before_tax = subtotal(items)
    return before_tax + before_tax * tax_percent // 100
''',
    '''def receipt(items, tax_percent):
    lines = []
    for item in items:
        cents = item["quantity"] * item["price_cents"]
        lines.append(f'{item["name"]} x{item["quantity"]} ${cents / 100:.2f}')
    lines.append(f"TOTAL ${total(items, tax_percent) / 100:.2f}")
    return "\\n".join(lines)
''',
]

# Rounds the tax up instead of down, so the locked tests fail.
WRONG_TOTAL = '''def total(items, tax_percent):
    before_tax = subtotal(items)
    return before_tax - (-before_tax * tax_percent // 100)
'''

AGENT_B = [
    AGENT_A[0],
    '''def total(items, tax_percent):
    amount = subtotal(items)
    tax = (amount * tax_percent) // 100
    return amount + tax
''',
    '''def _dollars(cents):
    return f"${cents // 100}.{cents % 100:02d}"


def receipt(items, tax_percent):
    lines = [
        f"{item['name']} x{item['quantity']} "
        + _dollars(item["quantity"] * item["price_cents"])
        for item in items
    ]
    return "\\n".join(lines + ["TOTAL " + _dollars(total(items, tax_percent))])
''',
]

# Seconds of "work" per milestone. A's second milestone is slow on purpose: it
# leaves time to click Kill Agent, and still ends inside the 30-second timeout.
PACE = {"agent-a": [7, 15, 9], "agent-b": [6, 6, 6]}
CODE = {"agent-a": AGENT_A, "agent-b": AGENT_B}
