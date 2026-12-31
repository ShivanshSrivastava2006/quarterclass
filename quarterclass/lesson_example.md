## Memory-bound or compute-bound
Inside a GPU there are two places. The big memory holds the tables. The compute cores do the calculating. Before anything can be calculated, its numbers must travel from the memory to the cores, and the results must travel back.
Board: a big memory box, a compute cores box, arrows both ways

Both have a speed. The cores do 989 trillion FLOPs a second. The road between them carries 3.35 trillion bytes a second. That speed of the road is called the *bandwidth*.
Board: label the cores 989 trillion FLOPs/s and the road 3.35 trillion bytes/s

989 divided by 3.35 is about 295. So in the time it takes to bring in 1 byte, the cores could do about 295 calculations.

It is a cook with one helper. The cook chops 300 onions in the time the helper needs to fetch a single one from the cellar. So the cook mostly stands there with the knife in the hand, looking at the door. The cook is the cores, the helper is the road.
Board: a cook with a knife, a helper on the cellar stairs carrying one onion

**For each byte that arrives, the chip could do about 300 calculations.**

---
Let's use that. Take 1 million numbers and change every negative one to 0. This step is called *ReLU*. Each number is 2 bytes. We read it, and we write it back. So 4 million bytes travel.
Board: 1 million numbers go in and out: 2 MB in + 2 MB out = 4 MB

At 3.35 trillion bytes a second, the travelling takes about 1.2 µs. The calculating is only 1 million simple checks, and that takes about 0.001 µs.
Board: two bars: moving 1.2 µs, calculating 0.001 µs

Moving and calculating can overlap: while one piece is being worked on, the next is already on the road. So the total time is not the sum. It is about the longer of the two.

How long does this step take, and what are the cores doing for most of that time?
Answer: About 1.2 µs, the longer of the two. For nearly all of it the cores wait for numbers to arrive.

---
When the moving takes longer, we say the step is *memory-bound*. When the calculating takes longer, it is *compute-bound*. In the kitchen: either the cook waits for the helper, or the onions pile up in front of the cook.
Board: a balance: moving on one side, calculating on the other, labels memory-bound and compute-bound

Here is a surprise. There is a smoother version of ReLU called *GELU*. It needs about 20 calculations for each number instead of 1.

So is GELU 20 times slower? Say what you expect, and why.
Answer: No, about the same speed. The same 4 million bytes travel, about 1.2 µs, and 20 times almost nothing is still almost nothing: about 0.02 µs. The cook now cuts every onion 20 times finer, and is still done long before the helper is back.

---
There is a quick test that needs no timing. Divide the calculations by the bytes moved. That number is called the *arithmetic intensity*. It says how much work you get out of each byte.
Board: arithmetic intensity = calculations ÷ bytes moved

ReLU does 1 calculation for every 4 bytes, so its intensity is 0.25. GELU does 20 for every 4 bytes, so 5. The chip could do about 295.
Board: a number line with ReLU 0.25, GELU 5 and the chip's 295

**Below 295 the chip waits for data. Above 295 the chip is the limit.**
