/** The small line icons of the alert view. */
const icon = (d: string) =>
  function AlertIcon() {
    return (
      <svg className="alert-create-icon" viewBox="0 0 16 16" aria-hidden="true">
        <path d={d} />
      </svg>
    );
  };

export const BellIcon = icon('M4 11V7a4 4 0 0 1 8 0v4l1 1.5H3L4 11ZM6.5 14h3');
export const MailIcon = icon('M2 3.5h12v9H2zM2 4l6 5 6-5');
export const LinkIcon = icon('M7 5H5a3 3 0 0 0 0 6h2M9 5h2a3 3 0 0 1 0 6H9M5.5 8h5');
export const NotesIcon = icon('M3 2.5h8v11H3zM5.5 6h3M5.5 9h2M13.5 4 9 9.5');
export const MessageIcon = icon('M4 2h5l3 3v9H4zM6 8h4M6 11h4');
export const BracesIcon = icon('M6 3C4 3 5 7 3 8c2 1 1 5 3 5M10 3c2 0 1 4 3 5-2 1-1 5-3 5');
