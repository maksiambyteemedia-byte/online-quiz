/**
 * Works out how to change a batch's courses. `editable` are the courses the user may choose from
 * (admin: every active course; teacher: the ones they teach). Courses outside it, such as an
 * archived one or another teacher's, are kept as they are. `unknown` lists choices the user may
 * not make; nothing should be saved then.
 */
export function planCourseChange(input: {
  current: readonly string[];
  editable: readonly string[];
  selected: readonly string[];
}): { add: string[]; remove: string[]; unknown: string[] } {
  const current = new Set(input.current);
  const editable = new Set(input.editable);
  const selected = new Set(input.selected);
  return {
    add: [...selected].filter((id) => editable.has(id) && !current.has(id)),
    remove: [...current].filter((id) => editable.has(id) && !selected.has(id)),
    unknown: [...selected].filter((id) => !editable.has(id) && !current.has(id)),
  };
}
