/** Sócios and athlete billing records share a table, but have separate views.
 * @param {{member_type: string, athlete_id: string | null}} member
 */
export function isAssociateMember(member) {
  return member.member_type === "associate" && !member.athlete_id;
}
