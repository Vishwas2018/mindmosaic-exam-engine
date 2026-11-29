# Cloud Run request-based cost model, europe-west9 (Tier 2). Prices/allowances: see docs/cloudrun/COST-CONTROL.md
CPU, MEM, REQ = 0.0000336, 0.0000035, 0.40/1e6          # USD per vCPU-s, GiB-s, request (Tier-2 est; Tier 1 is 0.000024/0.0000025)
FREE_CPU, FREE_MEM, FREE_REQ = 128571, 257142, 2_000_000
EGRESS = 0.12                                            # USD/GB internet egress from Europe (Premium), no free allowance outside N. America
REQ_PER_STUDENT = 1200                                   # 12 sessions x ~100 requests
EGRESS_GB_PER_STUDENT = 0.10
def cost(n, wall_s_per_req, cold_starts):
    reqs = n*REQ_PER_STUDENT
    secs = reqs*wall_s_per_req + cold_starts*4           # 4 billed seconds per cold start (boosted)
    c = max(0, secs-FREE_CPU)*CPU; m = max(0, secs-FREE_MEM)*MEM; r = max(0, reqs-FREE_REQ)*REQ
    e = n*EGRESS_GB_PER_STUDENT*EGRESS
    return secs, c+m+r, e
print("students | reqs/mo | billed-s (scen) | compute$ | egress$ | total$")
for label, w in (("A near Supabase (0.25s/req)",0.25),("B central (0.5s/req)",0.5),("C far Supabase (1.1s/req)",1.1)):
    print(label)
    for n,cs in ((10,40),(50,80),(100,120),(500,300),(1000,500)):
        secs,comp,e = cost(n,w,cs)
        print(f"  {n:5d} | {n*REQ_PER_STUDENT:9,d} | {secs:10,.0f} | {comp:7.2f} | {e:6.2f} | {comp+e:7.2f}")
