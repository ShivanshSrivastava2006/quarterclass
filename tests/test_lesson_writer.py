import json
import time

import pytest

from quarterclass import lesson_writer as writer

LESSON = '''## One: bytes
A number costs *bytes*. We count them.
Board: 4 boxes

**Two bytes are half of four.**

How many bytes do 3 numbers of 2 bytes take? Answer: 6, because 3 × 2 = 6.
---
Now a bigger table.
## Two: speed
The chip waits. That is all.
'''


def test_parse_reads_rows_boards_terms_and_answers():
    titles, steps = writer.parse(LESSON)
    assert titles == ['One: bytes', 'Two: speed'] and [s.topic for s in steps] == [0, 0, 1]
    first = steps[0]
    assert first.rows[0] == ('A number costs bytes. We count them.', ('bytes',), False) and first.boards[0] == '4 boxes'
    assert first.rows[1][2] and first.rows[2][0].endswith('?') and first.answer.startswith('6')
    for bad in ('', 'no headings', '## Empty\n', '## A\nwords\n## B\n'):
        with pytest.raises(ValueError):
            writer.parse(bad)


def fake(slow=(), broken=()):
    calls = []

    def ask(prompt, form, tokens):
        calls.append(prompt)
        if form:
            return json.dumps(dict(example='e', topics=[dict(title=t, problem='p', teaches='t', steps=2) for t in 'AB']))
        for t in 'AB':
            if f'"{t}", in' in prompt:
                if t in broken or t in slow and sum(f'"{t}", in' in c for c in calls) == 1 and not time.sleep(1):
                    raise OSError if t in broken else TimeoutError
                return f'Words about {t}.'
        return 'Opening words.'
    return ask


def test_write_gives_the_opening_first_and_asks_again_for_a_slow_topic(monkeypatch):
    monkeypatch.setattr(writer, 'SLOW_S', .1)
    said = []
    text = writer.write('body', fake(slow='B'), said.append)
    assert said == ['Opening words.'] and writer.parse(text)[0] == ['Overview', 'A', 'B']
    assert writer.parse(text)[1][0].rows[0][0] == 'Opening words.' and writer.parse(text)[1][1].topic == 1
    with pytest.raises(OSError):
        writer.write('body', fake(broken='B'), said.append)


def test_runaway_step_is_rewritten_before_it_can_be_taught():
    ask = fake()
    attempts = []

    def draft(prompt, form, tokens):
        if '"A", in' in prompt:
            attempts.append(prompt)
            if len(attempts) == 1:
                return 'Let us recount the pieces. ' * 90
        return ask(prompt, form, tokens)

    text = writer.write('body', draft)
    assert len(attempts) == 2
    assert 'recount' not in text and 'Words about A.' in text


def test_step_limit_only_counts_spoken_words_of_one_step():
    ask = fake()

    def draft(prompt, form, tokens):
        if '"A", in' in prompt:
            return ('Short example. ' * 80 + '\nBoard: ' + 'point ' * 300 + '\n---\n') * 3
        return ask(prompt, form, tokens)

    assert writer.write('body', draft).count('Short example.') == 240


def test_review_can_fix_an_answer_and_its_drawing_without_rewriting_the_lesson():
    def ask(prompt, form, tokens):
        assert '8 eggs' in prompt and '12 eggs' in prompt
        return '3 | Board: 4 × 3 = 12\n6 | Answer: 12 eggs.'
    draft = '## Count\nFour groups of three.\nBoard: 4 × 3 = 8\n\nHow many eggs?\nAnswer: 8 eggs.'
    fixed = writer.review('12 eggs', draft, ask)
    assert writer.parse(fixed)[1][0].answer == '12 eggs.'
    assert 'Board: 4 × 3 = 12' in fixed
    assert len(writer.parse(fixed)[1]) == 1


@pytest.mark.parametrize('response', ['1 | ## Replacement', '2 | ---', '2 | Board: secret',
                                       '2 | Is this a question?', '2 | ' + 'word ' * 300, '100 | Bad'])
def test_review_cannot_restructure_or_block_a_lesson(response):
    def down(*args):
        raise TimeoutError
    draft = '## Wind\nWind carries seeds.'
    assert writer.review('Seeds', draft, down) == draft
    assert writer.review('Seeds', draft, lambda *a: response) == draft


@pytest.mark.parametrize('claim', ['After 12 months the balance cannot change.',
                                   'With 3 votes the winner is always unchanged.'])
def test_review_targets_numerical_claims_in_the_existing_call(claim):
    draft = '## Example\nNever mix units.\n\n' + claim
    prompts = []
    def ask(prompt, *_):
        prompts.append(prompt)
        return 'OK'
    assert writer.review('Notes', draft, ask) == draft
    assert len(prompts) == 1
    assert 'First challenge lines 4.' in prompts[0]
    assert '4 | ' + claim in prompts[0]


def test_short_note_keeps_topics_but_requests_fewer_steps():
    prompts = []
    def ask(prompt, form, tokens):
        if form:
            return json.dumps(dict(example='e', topics=[dict(title=t, problem='p', teaches='t', steps=6) for t in 'AB']))
        prompts.append(prompt)
        return 'Example.'
    text = writer.write('Small note.', ask)
    assert writer.parse(text)[0][-2:] == ['A', 'B']
    assert sum('in 3 steps' in p and 'WRITE NOW' in p for p in prompts) == 2


def test_outline_selects_motion_for_each_topic_without_another_call():
    topics = ['graph', 'vectors', 'grid', 'none', 'unexpected']
    prompts = {}
    def ask(prompt, form, tokens):
        if form:
            return json.dumps(dict(example='e', topics=[
                dict(title=f'T{i}', problem='p', teaches='t', steps=2, motion=m)
                for i, m in enumerate(topics)]))
        if 'WRITE NOW topic' in prompt:
            i = int(prompt.split('WRITE NOW topic ')[1].split(',')[0]) - 1
            prompts[i] = prompt
        return 'One example.'
    writer.write('Note.', ask)
    for i, motion in enumerate(topics):
        choices = [m for m in topics if f'Board: move {m} ' in prompts[i]]
        assert choices == ([motion] if i < 3 else [])
        if choices:
            assert prompts[i].rindex('Board: move ') > prompts[i].index('WRITE NOW topic')
    schema = writer.OUTLINE_FORM['properties']['topics']['items']
    assert 'motion' in schema['properties'] and 'motion' in writer.AS_JSON


def test_a_file_that_is_a_finished_lesson_is_taught_as_it_is(tmp_path, monkeypatch):
    monkeypatch.setattr(writer, 'FOLDER', tmp_path)
    ready = '## Counting\n' + '\n\n'.join(f'Sentence {i}.\nBoard: box {i}' for i in range(5)) + '\n\nHow many?\nAnswer: Five.\n'
    assert writer.saved(ready) == ready
    assert writer.saved('## Notes\nPlain notes.\nBoard: one drawing\n') == ''  # ordinary notes still become a lesson
    assert writer.saved('Board: a\n' * 6) == ''  # nothing to teach in it
