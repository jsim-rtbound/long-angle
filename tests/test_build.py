"""python -m pytest tests"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'pipeline'))
from build import depth, handoffs, is_forward, merge_fights  # noqa: E402


def ev(t, k='dmg', p='1', w='operator'):
    return {'g': 'g1', 'r': 3, 'p': p, 'w': w, 't': t, 'k': k, 'team': 'A', 'xy': [0, 0]}


def test_damage_then_kill_is_one_fight():
    out = merge_fights([ev(1000), ev(1000, 'kill'), ev(1900), ev(9000)])
    assert len(out) == 2
    assert out[0]['kill'] is True
    assert out[1]['kill'] is False


def test_different_players_are_different_fights():
    assert len(merge_fights([ev(1000, p='1'), ev(1100, p='2')])) == 2


def test_depth_runs_from_defender_to_attacker_centre():
    axis = ((0, 0), (100, 0))
    assert depth((0, 50), axis) == 0
    assert depth((100, -20), axis) == 1
    assert depth((25, 0), axis) == 0.25


def test_forward_depends_on_side():
    assert is_forward(0.4, 'defender', 0.3)
    assert not is_forward(0.2, 'defender', 0.3)
    assert is_forward(0.2, 'attacker', 0.3)


def test_handoffs_count_only_back_to_back_rounds_of_one_game():
    rounds = [('g1', 1, 'a'), ('g1', 2, 'a'), ('g1', 3, 'b'), ('g1', 5, 'b'), ('g2', 6, 'b'), ('g2', 7, None)]
    assert handoffs(rounds) == (1, 2)
