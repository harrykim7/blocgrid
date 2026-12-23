from datetime import date

from pipeline.untc import in_force, parse_participants

ROW = '<tr class="trBWhite"><td>{}<br></td><td>3 Dec 1997</td><td>{}<br></td></tr>'


def test_parse_rows():
    html = "".join([
        ROW.format("<A href='#x'>Congo</A>", " 4 May\t 2001 "),
        ROW.format("Bolivia (Plurinational State of)", "9 Jun 1998 a"),
        ROW.format("Finland <sup>2</sup>", "[ 9 Jan 2012 a]"),
        ROW.format("Algeria", "&nbsp;"),
        ROW.format("Cook Islands", "15 Mar 2006")])
    rows, others = parse_participants(html)
    assert rows == {"CG": (date(2001, 5, 4), False), "BO": (date(1998, 6, 9), False),
                    "FI": (date(2012, 1, 9), True)}
    assert others == ["Cook Islands"]


def test_in_force_rules():
    # Rome Statute art. 126: first day of the month after the 60th day.
    assert in_force("icc", date(2023, 11, 14)) == date(2024, 2, 1)
    assert in_force("icc", date(2000, 1, 1)) == date(2002, 7, 1)
    # Ottawa art. 17 / Oslo art. 17: first day of the sixth month after deposit month.
    assert in_force("mine-ban", date(2025, 6, 25)) == date(2025, 12, 1)
    # TPNW art. 15: 90 days. UNCLOS art. 308: 30th day.
    assert in_force("tpnw", date(2024, 1, 1)) == date(2024, 3, 31)
    assert in_force("unclos", date(2024, 1, 1)) == date(2024, 1, 31)
    # CTBT is not in force: the test is ratification itself.
    assert in_force("ctbt", date(2024, 1, 1)) == date(2024, 1, 1)
