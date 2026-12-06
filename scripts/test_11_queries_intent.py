from agents.conversation_agent import detect_intent

queries = [
    "Show all buses from Delhi to Katra",
    "Show private buses from Delhi to Katra",
    "Show government buses from Delhi to Katra",
    "Show AC sleeper buses",
    "Show direct buses only",
    "Show connecting buses via Jammu",
    "Show buses from Chandigarh to Katra",
    "Show buses from Amritsar to Katra",
    "Which is the cheapest verified option?",
    "Compare bus and train travel",
    "Change my selected bus to Laxmi Holidays",
]

for q in queries:
    intent = detect_intent(q)
    print(f"'{q}' -> {intent}")

