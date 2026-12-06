import sys, io
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
import os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

from agents.central_agent import process_conversational_turn, llm_circuit_breaker
import uuid, time

llm_circuit_breaker.reset()
# Trip the breaker
sid = str(uuid.uuid4())
process_conversational_turn('Plan a Vaishno Devi trip from Delhi for 2', sid)
process_conversational_turn('What transport options?', sid)
print('CB state after trip:', llm_circuit_breaker.state)

times = []
for i in range(3):
    sid2 = str(uuid.uuid4())
    t0 = time.time()
    r = process_conversational_turn('What is the emergency helpline for Vaishno Devi?', sid2)
    ms = (time.time() - t0) * 1000
    times.append(ms)
    mode = r.get('execution_mode', '?')
    print(f'  Run {i+1}: {round(ms)}ms  mode={mode}')

print(f'min: {round(min(times))}ms  max: {round(max(times))}ms')

