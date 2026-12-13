"""Qualification-only checks: distinguish project quota denial from global exhaustion."""
MIB = 1024 * 1024


def require_denial(mode, result, limits, free_bytes, free_inodes):
    if mode not in ('bytes', 'inodes') or result not in ('EDQUOT', 'ENOSPC'):
        raise ValueError('project denial missing')
    if free_bytes < 80 * MIB or free_inodes < 1100:
        raise ValueError('global filesystem capacity insufficient for proof')
    hard_bytes, hard_inodes = limits['hardBytes'], limits['hardInodes']
    used_bytes, used_inodes = limits['usedBytes'], limits['usedInodes']
    if hard_bytes != 64 * MIB or hard_inodes != 1024 or limits.get('enforced') is not True:
        raise ValueError('project quota envelope not verified')
    if not 0 <= used_bytes <= hard_bytes or not 1 <= used_inodes <= hard_inodes:
        raise ValueError('project usage outside envelope')
    # XFS block reservation and speculative preallocation can cause early refusal.
    # Require substantial usage near the limit, plus independent global headroom.
    if mode == 'bytes' and used_bytes < hard_bytes - 16 * MIB:
        raise ValueError('block usage too low for quota evidence')
    if mode == 'inodes' and used_inodes < hard_inodes - 8:
        raise ValueError('inode usage too low for quota evidence')
    return {'errno': result, 'globalFreeBytes': free_bytes, 'globalFreeInodes': free_inodes,
            'usedBytes': used_bytes, 'usedInodes': used_inodes}
