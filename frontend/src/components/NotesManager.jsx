import { Component } from 'react';
import { API_BASE, parseJsonSafe, safeStorage } from '../api.js';

class NotesManager extends Component {
  constructor(props) {
    super(props);
    this.state = {
      file: null,
      fileInputKey: 0,
      subjectId: props.defaultSubjectId || '',
      filterSubjectId: '',

      notes: [],
      loadingNotes: false,
      uploading: false,
      deletingId: null,

      message: '',
      error: ''
    };
  }

  componentDidMount() {
    this.fetchNotes();
  }

  componentDidUpdate(prevProps) {
    if (prevProps.defaultSubjectId !== this.props.defaultSubjectId && this.props.defaultSubjectId) {
      this.setState({ subjectId: this.props.defaultSubjectId });
    }
  }

  getAuthToken() {
    return this.props.token || safeStorage.getItem('token') || '';
  }

  handleAuthStatus(response, data) {
    if (response.status === 401 || response.status === 403) {
      if (typeof this.props.onAuthError === 'function') {
        this.props.onAuthError(data.error || 'Session expired. Please log in again.');
      }
      return true;
    }
    return false;
  }

  fetchNotes = async (overrideFilter) => {
    const authToken = this.getAuthToken();
    if (!authToken) {
      this.setState({ error: 'Missing JWT token. Please log in first.' });
      return;
    }

    const filterValue =
      overrideFilter !== undefined ? overrideFilter : this.state.filterSubjectId;
    const trimmedFilter = String(filterValue).trim();

    if (trimmedFilter && !/^\d+$/.test(trimmedFilter)) {
      this.setState({ error: 'Filter subject_id must be a valid numeric ID.' });
      return;
    }

    this.setState({ loadingNotes: true, error: '' });

    try {
      const query = trimmedFilter
        ? `?subject_id=${encodeURIComponent(trimmedFilter)}`
        : '';

      const response = await fetch(`${API_BASE}/notes${query}`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${authToken}`
        }
      });

      const data = await parseJsonSafe(response);
      if (this.handleAuthStatus(response, data)) return;

      if (!response.ok) {
        throw new Error(data.error || 'Failed to load notes.');
      }

      this.setState({ notes: data.notes || [] });
    } catch (err) {
      this.setState({ error: err.message || 'Failed to load notes.' });
    } finally {
      this.setState({ loadingNotes: false });
    }
  };

  handleFilterSubmit = (e) => {
    e.preventDefault();
    this.fetchNotes();
  };

  handleClearFilter = () => {
    this.setState({ filterSubjectId: '' }, () => this.fetchNotes(''));
  };

  handleFileChange = (e) => {
    const selectedFile = e.target.files?.[0] || null;
    if (
      selectedFile &&
      selectedFile.type !== 'application/pdf' &&
      !selectedFile.name.toLowerCase().endsWith('.pdf')
    ) {
      this.setState((prev) => ({
        file: null,
        fileInputKey: prev.fileInputKey + 1,
        error: 'Please select a valid PDF file.',
        message: ''
      }));
      return;
    }
    this.setState({ file: selectedFile, error: '', message: '' });
  };

  handleUpload = async (e) => {
    e.preventDefault();
    const { file, subjectId } = this.state;
    const authToken = this.getAuthToken();
    const trimmedSubjectId = String(subjectId).trim();

    if (!file) {
      this.setState({ error: 'Please select a PDF file first.' });
      return;
    }
    if (!trimmedSubjectId || !/^\d+$/.test(trimmedSubjectId)) {
      this.setState({ error: 'Please enter a valid numeric Subject ID (create a subject first if needed).' });
      return;
    }
    if (!authToken) {
      this.setState({ error: 'Missing JWT token. Please log in first.' });
      return;
    }

    this.setState({ uploading: true, error: '', message: '' });

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('subject_id', trimmedSubjectId);

      // Do NOT set Content-Type manually with FormData; fetch sets multipart boundary
      const response = await fetch(`${API_BASE}/upload`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${authToken}`
        },
        body: formData
      });

      const data = await parseJsonSafe(response);
      if (this.handleAuthStatus(response, data)) return;

      if (!response.ok) {
        throw new Error(data.error || 'Failed to upload PDF.');
      }

      this.setState(
        (prevState) => ({
          file: null,
          fileInputKey: prevState.fileInputKey + 1,
          message: `Indexed "${data.fileName}" (${data.extractedTextLength} chars extracted).`
        }),
        () => {
          this.fetchNotes();
          if (typeof this.props.onNoteChange === 'function') {
            this.props.onNoteChange();
          }
        }
      );
    } catch (err) {
      this.setState({ error: err.message || 'Failed to upload PDF.' });
    } finally {
      this.setState({ uploading: false });
    }
  };

  handleDelete = async (noteId) => {
    const authToken = this.getAuthToken();
    if (!authToken) {
      this.setState({ error: 'Missing JWT token. Please log in first.' });
      return;
    }

    this.setState({ deletingId: noteId, error: '', message: '' });

    try {
      const response = await fetch(`${API_BASE}/notes/${noteId}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${authToken}`
        }
      });

      const data = await parseJsonSafe(response);
      if (this.handleAuthStatus(response, data)) return;

      if (!response.ok) {
        throw new Error(data.error || 'Failed to delete note.');
      }

      this.setState(
        (prevState) => ({
          notes: prevState.notes.filter((note) => note.id !== noteId),
          message: `Deleted note #${noteId}.`
        }),
        () => {
          if (typeof this.props.onNoteChange === 'function') {
            this.props.onNoteChange();
          }
        }
      );
    } catch (err) {
      this.setState({ error: err.message || 'Failed to delete note.' });
    } finally {
      this.setState({ deletingId: null });
    }
  };

  formatSize(bytes) {
    if (typeof bytes !== 'number' || Number.isNaN(bytes)) return '—';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  render() {
    const {
      fileInputKey,
      subjectId,
      filterSubjectId,
      notes,
      loadingNotes,
      uploading,
      deletingId,
      message,
      error
    } = this.state;

    return (
      <div style={styles.container}>
        <h2 style={styles.heading}>Notes &amp; PDF Upload</h2>

        {/* Upload Form */}
        <form onSubmit={this.handleUpload} style={styles.form}>
          <div style={styles.row}>
            <div style={styles.field}>
              <label style={styles.label}>PDF File *</label>
              <input
                key={fileInputKey}
                type="file"
                accept=".pdf,application/pdf"
                onChange={this.handleFileChange}
                style={styles.input}
              />
            </div>

            <div style={styles.field}>
              <label style={styles.label}>Subject ID *</label>
              <input
                type="text"
                placeholder="e.g. 1"
                value={subjectId}
                onChange={(e) => this.setState({ subjectId: e.target.value })}
                style={styles.input}
              />
            </div>
          </div>

          <button type="submit" disabled={uploading} style={styles.primaryBtn}>
            {uploading ? 'Uploading & indexing...' : 'Upload & Index PDF'}
          </button>
        </form>

        {message && <div style={styles.successBox}>{message}</div>}
        {error && <div style={styles.errorBox}>{error}</div>}

        {/* Filter & Refresh Bar */}
        <form onSubmit={this.handleFilterSubmit} style={styles.filterBar}>
          <input
            type="text"
            placeholder="Filter by subject_id (optional)"
            value={filterSubjectId}
            onChange={(e) => this.setState({ filterSubjectId: e.target.value })}
            style={{ ...styles.input, maxWidth: '220px' }}
          />
          <button
            type="submit"
            disabled={loadingNotes}
            style={styles.secondaryBtn}
          >
            {loadingNotes ? 'Loading...' : 'Refresh Notes'}
          </button>
          {filterSubjectId.trim() !== '' && (
            <button
              type="button"
              onClick={this.handleClearFilter}
              disabled={loadingNotes}
              style={styles.secondaryBtn}
            >
              Clear
            </button>
          )}
        </form>

        {/* Notes List */}
        {loadingNotes && notes.length === 0 ? (
          <p style={styles.muted}>Loading notes...</p>
        ) : notes.length === 0 ? (
          <p style={styles.muted}>No uploaded notes found.</p>
        ) : (
          <div style={styles.list}>
            {notes.map((note) => (
              <div key={note.id} style={styles.card}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={styles.fileName}>{note.file_name}</div>
                  <div style={styles.meta}>
                    ID: #{note.id} · Subject: {note.subject_id} · Size:{' '}
                    {this.formatSize(note.file_size)}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => this.handleDelete(note.id)}
                  disabled={deletingId === note.id}
                  style={styles.deleteBtn}
                >
                  {deletingId === note.id ? 'Deleting...' : 'Delete'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }
}

const styles = {
  container: {
    maxWidth: '720px',
    margin: '24px auto',
    padding: '20px',
    fontFamily: 'system-ui, -apple-system, sans-serif',
    color: '#1f2937'
  },
  heading: {
    marginBottom: '14px'
  },
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
    padding: '16px',
    border: '1px solid #e5e7eb',
    borderRadius: '8px',
    background: '#ffffff'
  },
  row: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: '12px'
  },
  field: {
    display: 'flex',
    flexDirection: 'column',
    gap: '4px'
  },
  label: {
    fontSize: '14px',
    fontWeight: 500
  },
  input: {
    padding: '8px 10px',
    border: '1px solid #d1d5db',
    borderRadius: '6px',
    fontSize: '14px'
  },
  primaryBtn: {
    padding: '10px 16px',
    border: 'none',
    borderRadius: '6px',
    background: '#2563eb',
    color: '#fff',
    fontWeight: 600,
    cursor: 'pointer'
  },
  secondaryBtn: {
    padding: '8px 14px',
    border: '1px solid #d1d5db',
    borderRadius: '6px',
    background: '#f9fafb',
    color: '#1f2937',
    fontWeight: 500,
    cursor: 'pointer'
  },
  deleteBtn: {
    padding: '7px 12px',
    border: '1px solid #fecaca',
    borderRadius: '6px',
    background: '#fef2f2',
    color: '#b91c1c',
    fontWeight: 600,
    cursor: 'pointer',
    flexShrink: 0
  },
  filterBar: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '10px',
    marginTop: '18px',
    marginBottom: '12px',
    alignItems: 'center'
  },
  list: {
    display: 'flex',
    flexDirection: 'column',
    gap: '10px'
  },
  card: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '12px',
    padding: '12px 14px',
    border: '1px solid #e5e7eb',
    borderRadius: '8px',
    background: '#ffffff'
  },
  fileName: {
    fontWeight: 600,
    fontSize: '15px',
    wordBreak: 'break-word'
  },
  meta: {
    fontSize: '12px',
    color: '#6b7280',
    marginTop: '3px'
  },
  muted: {
    color: '#6b7280',
    fontSize: '14px'
  },
  successBox: {
    marginTop: '12px',
    padding: '10px 12px',
    borderRadius: '6px',
    background: '#f0fdf4',
    border: '1px solid #bbf7d0',
    color: '#166534',
    fontSize: '14px'
  },
  errorBox: {
    marginTop: '12px',
    padding: '10px 12px',
    borderRadius: '6px',
    background: '#fef2f2',
    border: '1px solid #fecaca',
    color: '#b91c1c',
    fontSize: '14px'
  }
};

export default NotesManager;
