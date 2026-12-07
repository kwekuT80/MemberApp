'use server';

import { createClient, createAdminClient } from '@/lib/supabase/server';
import { requireRegistrar } from '@/lib/auth/requireRegistrar';
import { DegreeRecord } from '@/types/degree';
import {
  computeSameDateExemplificationGroups,
  DegreeCategoryKey,
  SameDateCompanion,
} from '@/lib/utils/fraternalMilestones';

export interface MemberSameDateCohort {
  groupKey: string;
  degreeCategory: DegreeCategoryKey;
  degreeLabel: string;
  degreeDate: string;
  selfPlace: string | null;
  knownPlaces: string[];
  companions: SameDateCompanion[];
}

export async function getDegreesByMemberId(memberId: string): Promise<DegreeRecord[]> {
  const admin = await createAdminClient();
  const { data, error } = await admin
    .from('degrees')
    .select('*')
    .eq('member_id', memberId)
    .order('degree_date', { ascending: false });
  if (error) {
    console.error('Error fetching degrees:', error);
    return [];
  }
  return (data || []) as DegreeRecord[];
}

export async function saveDegrees(
  memberId: string,
  degrees: DegreeRecord[],
  toDeleteIds: string[]
): Promise<{ success: boolean; error?: string }> {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { success: false, error: 'Unauthorized. Please sign in.' };

    const admin = await createAdminClient();

    if (toDeleteIds && toDeleteIds.length > 0) {
      const { error: delErr } = await admin.from('degrees').delete().in('id', toDeleteIds);
      if (delErr) return { success: false, error: delErr.message };
    }

    for (const degree of degrees) {
      if (!(degree.degree_type || degree.degree_date || degree.degree_place)) continue;
      const payload = {
        member_id: memberId,
        degree_type: degree.degree_type || null,
        degree_date: degree.degree_date || null,
        degree_place: degree.degree_place || null
      };

      if (degree.id) {
        const { error: updateErr } = await admin.from('degrees').update(payload).eq('id', degree.id);
        if (updateErr) return { success: false, error: updateErr.message };
      } else {
        const { error: insertErr } = await admin.from('degrees').insert(payload);
        if (insertErr) return { success: false, error: insertErr.message };
      }
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || 'Error saving degree records' };
  }
}

/**
 * Returns each degree date recorded for `memberId` along with all other brothers
 * exemplified into the same degree category on that exact same date.
 */
export async function getSameDateCompanionsForMember(
  memberId: string
): Promise<MemberSameDateCohort[]> {
  try {
    const admin = await createAdminClient();
    const { data: rawMembers, error } = await admin
      .from('members')
      .select(
        'id, title, first_name, surname, status, is_deceased, date_joined, transfer_from, degree1_place, degrees(id, degree_type, degree_date, degree_place)'
      )
      .order('surname', { ascending: true });

    if (error || !rawMembers) return [];

    const allGroups = computeSameDateExemplificationGroups(rawMembers);
    const results: MemberSameDateCohort[] = [];

    for (const g of allGroups) {
      const selfEntry = g.companions.find((c) => c.memberId === memberId);
      if (!selfEntry) continue;

      results.push({
        groupKey: g.groupKey,
        degreeCategory: g.degreeCategory,
        degreeLabel: g.degreeLabel,
        degreeDate: g.degreeDate,
        selfPlace: selfEntry.degreePlace,
        knownPlaces: g.knownPlaces,
        companions: g.companions.filter((c) => c.memberId !== memberId),
      });
    }

    return results;
  } catch (err) {
    console.error('[getSameDateCompanionsForMember] Failed:', err);
    return [];
  }
}

/**
 * Registrar utility: copies a confirmed ceremony venue into blank `degree_place`
 * cells for selected degree rows in a same-date group without overwriting existing places.
 */
export async function backfillBlankDegreePlaces({
  degreeRecordIds,
  venuePlace,
}: {
  degreeRecordIds: string[];
  venuePlace: string;
}): Promise<{ success: boolean; updatedCount: number; error?: string }> {
  try {
    await requireRegistrar();
    const cleanPlace = venuePlace.trim();
    if (!cleanPlace) {
      return { success: false, updatedCount: 0, error: 'Venue place cannot be empty.' };
    }
    const validIds = (degreeRecordIds || []).filter(Boolean);
    if (validIds.length === 0) {
      return { success: false, updatedCount: 0, error: 'No blank degree record IDs provided.' };
    }

    const admin = await createAdminClient();
    const { data: rows, error: fetchErr } = await admin
      .from('degrees')
      .select('id, degree_place')
      .in('id', validIds);

    if (fetchErr) {
      return { success: false, updatedCount: 0, error: fetchErr.message };
    }

    const blankIds = (rows || [])
      .filter((r: any) => !r.degree_place || !String(r.degree_place).trim())
      .map((r: any) => r.id);

    if (blankIds.length === 0) {
      return { success: true, updatedCount: 0 };
    }

    const { error: updErr } = await admin
      .from('degrees')
      .update({ degree_place: cleanPlace })
      .in('id', blankIds);

    if (updErr) {
      return { success: false, updatedCount: 0, error: updErr.message };
    }

    return { success: true, updatedCount: blankIds.length };
  } catch (err: any) {
    return {
      success: false,
      updatedCount: 0,
      error: err?.message || 'Failed to update blank venues',
    };
  }
}
