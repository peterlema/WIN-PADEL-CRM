"""Compare Playmix contacts with a WIN snapshot without applying any changes."""

import argparse
from collections import Counter, defaultdict
import json
from pathlib import Path
import re
import unicodedata


def key(value):
    text = unicodedata.normalize('NFKD', str(value)).encode('ascii', 'ignore').decode().lower()
    return ' '.join(re.findall(r'[a-z]+', text))


def phone(value):
    """Normalization used by the first migration preview."""
    digits = re.sub(r'\D', '', str(value or ''))
    if digits.startswith('00'):
        digits = digits[2:]
    if digits.startswith('01115') and len(digits) == 13:
        digits = '11' + digits[5:]
    if len(digits) == 11 and digits.startswith('0'):
        digits = digits[1:]
    if len(digits) == 12 and digits.startswith('54'):
        digits = '549' + digits[2:]
    if len(digits) == 10 and not digits.startswith('15'):
        digits = '549' + digits
    if len(digits) == 13 and digits.startswith('549') and digits[3] not in '05':
        return digits
    # Keep explicit Brazilian numbers in their original numbering plan.
    if len(digits) in (12, 13) and digits.startswith('55'):
        return digits
    return None


def _match_phone(value):
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    raw = str(value or '').strip()
    if not re.fullmatch(r'\+?[0-9() .\s-]+', raw):
        return None
    digits = re.sub(r'[^0-9]', '', raw)
    international = raw.startswith('+') or digits.startswith('00')
    if international:
        country_number = digits.removeprefix('00')
        if len(country_number) not in (12, 13) or not country_number.startswith(('54', '55')):
            return None
    normalized = phone(raw)
    if normalized or international:
        return normalized

    # The mobile 15 may be present after a provincial area code. Only remove it
    # when the national number has exactly one possible area-code boundary.
    national = digits.removeprefix('0')
    if len(national) == 12 and national.startswith(('2', '3')):
        possible = [national[:i] + national[i + 2:] for i in (3, 4) if national[i:i + 2] == '15']
        if len(possible) == 1:
            return phone(possible[0])
    return None


def _identity(row):
    name = str(row.get('name') or '').strip()
    if not name:
        name = ' '.join(str(row.get(part) or '') for part in ('first_name', 'last_name')).strip()
    name = unicodedata.normalize('NFC', name)
    name_key = key(name)
    if (
        sum(len(part) > 1 for part in name_key.split()) < 2
        or any(not (char.isalpha() or char.isspace() or char in "-'’.") for char in name)
    ):
        name_key = ''
    return name_key, _match_phone(row.get('phone'))


def _candidate_index(identities):
    by_name, by_phone, by_surname = defaultdict(set), defaultdict(set), defaultdict(set)
    for ref, (name, number) in identities.items():
        if name:
            by_name[name].add(ref)
        if number:
            by_phone[number].add(ref)
        if name and number:
            by_surname[name.split()[-1]].add((ref, number))
    return by_name, by_phone, by_surname


def _candidate_groups(identity, index, *, excluded=None):
    name, number = identity
    by_name, by_phone, by_surname = index
    return {
        'SAME_FULL_NAME': by_name.get(name, set()) - {excluded},
        'SAME_PHONE': by_phone.get(number, set()) - {excluded},
        'NEAR_PHONE_AND_SURNAME': {
            ref for ref, candidate in by_surname.get(name.split()[-1], ())
            if ref != excluded and len(candidate) == len(number)
            and sum(a != b for a, b in zip(candidate, number)) == 1
        },
    }


def plan_playmix_clients(source_rows, existing_customers):
    """Return a deterministic plan, using 1-based source row indexes and WIN IDs."""
    source = {row_number: _identity(row) for row_number, row in enumerate(source_rows, 1)}
    existing = {row['id']: _identity(row) for row in existing_customers}
    if len(existing) != len(existing_customers) or any(
        not isinstance(customer_id, str) or not customer_id.strip() for customer_id in existing
    ):
        raise ValueError('Cada cliente de WIN debe tener un ID válido y único.')

    first_by_identity = {}
    for number, identity in source.items():
        if all(identity):
            first_by_identity.setdefault(identity, number)
    source_index = _candidate_index({number: identity for identity, number in first_by_identity.items()})
    win_index = _candidate_index(existing)
    win_names, win_phones, _ = win_index

    rows = []
    for number, identity in source.items():
        row = {'sourceRow': number}
        if not all(identity):
            reasons = [reason for value, reason in zip(identity, ('FULL_NAME_REQUIRED', 'VALID_PHONE_REQUIRED')) if not value]
            rows.append({**row, 'status': 'INCOMPLETE', 'reasons': reasons})
            continue
        first = first_by_identity[identity]
        if number != first:
            rows.append({**row, 'status': 'DUPLICATE', 'duplicateOf': first})
            continue

        name, phone_number = identity
        exact = win_names.get(name, set()) & win_phones.get(phone_number, set())
        if len(exact) == 1:
            rows.append({**row, 'status': 'MATCHED', 'existingCustomerId': next(iter(exact))})
            continue
        if exact:
            rows.append({**row, 'status': 'REVIEW', 'reasons': ['MULTIPLE_WIN_MATCHES'], 'candidateCustomerIds': sorted(exact)})
            continue

        source_groups = _candidate_groups(identity, source_index, excluded=number)
        win_groups = _candidate_groups(identity, win_index)
        reasons = [reason for reason in source_groups if source_groups[reason] or win_groups[reason]]
        if reasons:
            rows.append({
                **row, 'status': 'REVIEW', 'reasons': reasons,
                'candidateSourceRows': sorted(set().union(*source_groups.values())),
                'candidateCustomerIds': sorted(set().union(*win_groups.values())),
            })
        else:
            rows.append({**row, 'status': 'NEW'})

    return {'summary': dict(Counter(row['status'] for row in rows)), 'rows': rows}


def main():
    parser = argparse.ArgumentParser(description='Previsualizá el cruce de clientes Playmix y WIN sin importar datos.')
    parser.add_argument('playmix', type=Path, help='JSON con la lista de contactos a comparar')
    parser.add_argument('win', type=Path, help='JSON con la lista de fichas WIN actuales')
    args = parser.parse_args()
    result = plan_playmix_clients(
        json.loads(args.playmix.read_text(encoding='utf-8')),
        json.loads(args.win.read_text(encoding='utf-8')),
    )
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
