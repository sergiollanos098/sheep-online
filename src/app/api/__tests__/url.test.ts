import { afterEach, describe, expect, it } from 'vitest';
import { supabaseUrl } from '@/lib/supabase/url';

describe('supabaseUrl', () => {
  afterEach(() => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  });

  it.each([
    ['https://abcd.supabase.co', 'https://abcd.supabase.co'],
    ['https://abcd.supabase.co/', 'https://abcd.supabase.co'],
    ['https://abcd.supabase.co/rest/v1/', 'https://abcd.supabase.co'],
    ['  "https://abcd.supabase.co/rest/v1"  ', 'https://abcd.supabase.co'],
  ])('%s -> %s', (raw, expected) => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = raw;
    expect(supabaseUrl()).toBe(expected);
  });

  it('vacía o inválida -> null', () => {
    expect(supabaseUrl()).toBeNull();
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'no es una url';
    expect(supabaseUrl()).toBeNull();
  });
});
