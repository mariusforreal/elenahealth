export const CLINICAL_ROLES = ['admin', 'doctor', 'nurse'];

export interface Caller {
  role: string;
  patientId: string;
}

/** Clinical staff may see any discharge summary; a patient only their own. */
export function canRead(caller: Caller, patientId: string): boolean {
  if (CLINICAL_ROLES.includes(caller.role)) {
    return true;
  }
  return caller.role === 'patient' && caller.patientId !== '' && caller.patientId === patientId;
}

/** Only doctors may issue a discharge summary. */
export function canWrite(caller: Caller): boolean {
  return caller.role === 'doctor';
}
