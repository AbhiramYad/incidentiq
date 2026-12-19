// Client-side checks mirror the API rules so users get instant feedback.
// The server re-validates everything; these are a convenience, not security.

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateLogin({ email, password }) {
  const errors = {};
  if (!EMAIL.test(email.trim())) errors.email = 'Enter a valid email address';
  if (!password) errors.password = 'Password is required';
  return errors;
}

export function validateRegister({ name, email, password }) {
  const errors = {};
  if (name.trim().length < 2) errors.name = 'Name must be at least 2 characters';
  if (!EMAIL.test(email.trim())) errors.email = 'Enter a valid email address';
  if (password.length < 8) errors.password = 'Password must be at least 8 characters';
  else if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) errors.password = 'Use at least one letter and one number';
  return errors;
}

export function validateResolution(note) {
  return note.trim().length < 5 ? 'Describe how it was resolved (at least 5 characters)' : null;
}

export function validateActionItem({ title, dueDate }, today = new Date().toISOString().slice(0, 10)) {
  const errors = {};
  if (title.trim().length < 3) errors.title = 'Title must be at least 3 characters';
  if (dueDate && dueDate < today) errors.dueDate = 'Due date cannot be in the past';
  return errors;
}
