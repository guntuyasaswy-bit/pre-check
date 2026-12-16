import { Component } from 'react';
import { API_BASE, parseJsonSafe, safeStorage } from '../api.js';

const API_BASE_URL = `${API_BASE}/ai`;

class StudyAssistant extends Component {
  constructor(props) {
    super(props);
    this.state = {
      mode: 'quiz', // 'quiz' | 'study-plan'
      topic: '',
      subjectId: props.defaultSubjectId || '',
      questionCount: 5,
      availableMinutes: 60,

      loading: false,
      error: '',

      quizData: null,
      selectedAnswers: {},
      submitted: false,

      planData: null
    };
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

  handleGenerate = async (e) => {
    e.preventDefault();
    const { mode, topic, subjectId, questionCount, availableMinutes } = this.state;
    const authToken = this.getAuthToken();

    if (!topic.trim()) {
      this.setState({ error: 'Please enter a topic to study.' });
      return;
    }

    const trimmedSubjectId = String(subjectId).trim();
    if (trimmedSubjectId && !/^\d+$/.test(trimmedSubjectId)) {
      this.setState({ error: 'Subject ID must be a valid numeric ID (or leave it blank).' });
      return;
    }

    if (!authToken) {
      this.setState({ error: 'Missing JWT token. Please log in first.' });
      return;
    }

    this.setState({ loading: true, error: '' });

    try {
      const isQuiz = mode === 'quiz';
      const endpoint = isQuiz ? `${API_BASE_URL}/quiz` : `${API_BASE_URL}/study-plan`;
      const payload = isQuiz
        ? {
            topic: topic.trim(),
            subject_id: trimmedSubjectId || undefined,
            questionCount: Number(questionCount) || 5
          }
        : {
            topic: topic.trim(),
            subject_id: trimmedSubjectId || undefined,
            availableMinutes: Number(availableMinutes) || 60
          };

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify(payload)
      });

      const data = await parseJsonSafe(response);
      if (this.handleAuthStatus(response, data)) return;

      if (!response.ok) {
        throw new Error(data.error || 'Failed to generate AI content.');
      }

      if (isQuiz) {
        this.setState({
          quizData: data,
          selectedAnswers: {},
          submitted: false,
          planData: null
        });
      } else {
        this.setState({
          planData: data,
          quizData: null
        });
      }
    } catch (err) {
      this.setState({ error: err.message || 'Failed to generate AI content.' });
    } finally {
      this.setState({ loading: false });
    }
  };

  handleSelectOption(qIndex, optionIndex) {
    if (this.state.submitted) return;
    this.setState((prevState) => ({
      selectedAnswers: {
        ...prevState.selectedAnswers,
        [qIndex]: optionIndex
      }
    }));
  }

  handleSubmitQuiz = () => {
    this.setState({ submitted: true });
  };

  handleRetakeQuiz = () => {
    this.setState({ selectedAnswers: {}, submitted: false });
  };

  renderQuizSection() {
    const { quizData, selectedAnswers, submitted } = this.state;
    const questions = quizData?.questions || [];
    if (!quizData || questions.length === 0) return null;

    const answeredCount = Object.keys(selectedAnswers).length;
    const score = questions.reduce((acc, q, idx) => {
      return acc + (selectedAnswers[idx] === q.correctIndex ? 1 : 0);
    }, 0);

    return (
      <div style={styles.resultSection}>
        <div style={styles.metaBar}>
          <span>
            Topic: <strong>{quizData.topic}</strong>
          </span>
          <span>
            Chunks used: <strong>{quizData.chunksUsed}</strong>
          </span>
        </div>

        {submitted && (
          <div style={styles.scoreBanner}>
            Score: <strong>{score}</strong> / {questions.length} (
            {Math.round((score / questions.length) * 100)}%)
          </div>
        )}

        {questions.map((q, qIndex) => {
          const chosen = selectedAnswers[qIndex];
          const options = Array.isArray(q.options) ? q.options : [];
          return (
            <div key={qIndex} style={styles.card}>
              <p style={styles.questionText}>
                {qIndex + 1}. {q.question}
              </p>

              <div style={styles.optionsList}>
                {options.map((opt, optIndex) => {
                  const isSelected = chosen === optIndex;
                  const isCorrect = q.correctIndex === optIndex;

                  let optionStyle = { ...styles.optionBtn };
                  if (submitted) {
                    if (isCorrect) {
                      optionStyle = { ...optionStyle, ...styles.correctOption };
                    } else if (isSelected && !isCorrect) {
                      optionStyle = { ...optionStyle, ...styles.wrongOption };
                    }
                  } else if (isSelected) {
                    optionStyle = { ...optionStyle, ...styles.selectedOption };
                  }

                  return (
                    <button
                      key={optIndex}
                      type="button"
                      onClick={() => this.handleSelectOption(qIndex, optIndex)}
                      disabled={submitted}
                      style={optionStyle}
                    >
                      {String.fromCharCode(65 + optIndex)}. {opt}
                    </button>
                  );
                })}
              </div>

              {submitted && q.explanation && (
                <p style={styles.explanation}>
                  <strong>Explanation:</strong> {q.explanation}
                </p>
              )}
            </div>
          );
        })}

        {!submitted ? (
          <button
            type="button"
            onClick={this.handleSubmitQuiz}
            disabled={answeredCount < questions.length}
            style={{
              ...styles.primaryBtn,
              opacity: answeredCount < questions.length ? 0.6 : 1
            }}
          >
            Submit Answers ({answeredCount}/{questions.length} answered)
          </button>
        ) : (
          <button
            type="button"
            onClick={this.handleRetakeQuiz}
            style={styles.secondaryBtn}
          >
            Retake Quiz
          </button>
        )}
      </div>
    );
  }

  renderStudyPlanSection() {
    const { planData } = this.state;
    if (!planData?.plan) return null;

    const steps = Array.isArray(planData.plan.steps) ? planData.plan.steps : [];

    return (
      <div style={styles.resultSection}>
        <div style={styles.metaBar}>
          <span>
            Topic: <strong>{planData.topic}</strong>
          </span>
          <span>
            Chunks used: <strong>{planData.chunksUsed}</strong>
          </span>
        </div>

        <div style={styles.card}>
          <h3 style={{ marginTop: 0 }}>Overview</h3>
          <p style={{ marginBottom: 0 }}>{planData.plan.summary}</p>
        </div>

        {steps.map((step, sIdx) => (
          <div key={step.stepNumber ?? sIdx} style={styles.card}>
            <div style={styles.stepHeader}>
              <strong>
                Step {step.stepNumber ?? sIdx + 1}: {step.title}
              </strong>
              <span style={styles.badge}>{step.estimatedMinutes} mins</span>
            </div>
            <ul style={styles.focusList}>
              {(step.focusPoints || []).map((point, idx) => (
                <li key={idx}>{point}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    );
  }

  render() {
    const { mode, topic, subjectId, questionCount, availableMinutes, loading, error } =
      this.state;

    return (
      <div style={styles.container}>
        <h2 style={styles.heading}>PrepCheck AI Study Assistant</h2>

        {/* Mode Switcher */}
        <div style={styles.tabs}>
          <button
            type="button"
            onClick={() => this.setState({ mode: 'quiz', error: '' })}
            style={mode === 'quiz' ? styles.activeTab : styles.tab}
          >
            Practice Quiz
          </button>
          <button
            type="button"
            onClick={() => this.setState({ mode: 'study-plan', error: '' })}
            style={mode === 'study-plan' ? styles.activeTab : styles.tab}
          >
            Study Plan
          </button>
        </div>

        {/* Input Form */}
        <form onSubmit={this.handleGenerate} style={styles.form}>
          <div style={styles.field}>
            <label style={styles.label}>Topic *</label>
            <input
              type="text"
              placeholder="e.g. Deadlocks, SQL Joins, Normalization"
              value={topic}
              onChange={(e) => this.setState({ topic: e.target.value })}
              style={styles.input}
            />
          </div>

          <div style={styles.row}>
            <div style={styles.field}>
              <label style={styles.label}>Subject ID (optional)</label>
              <input
                type="text"
                placeholder="e.g. 1"
                value={subjectId}
                onChange={(e) => this.setState({ subjectId: e.target.value })}
                style={styles.input}
              />
            </div>

            {mode === 'quiz' ? (
              <div style={styles.field}>
                <label style={styles.label}>Questions (1–15)</label>
                <input
                  type="number"
                  min={1}
                  max={15}
                  value={questionCount}
                  onChange={(e) => this.setState({ questionCount: e.target.value })}
                  style={styles.input}
                />
              </div>
            ) : (
              <div style={styles.field}>
                <label style={styles.label}>Available Minutes</label>
                <input
                  type="number"
                  min={15}
                  max={300}
                  step={15}
                  value={availableMinutes}
                  onChange={(e) => this.setState({ availableMinutes: e.target.value })}
                  style={styles.input}
                />
              </div>
            )}
          </div>

          <button type="submit" disabled={loading} style={styles.primaryBtn}>
            {loading
              ? 'Generating from your notes...'
              : mode === 'quiz'
                ? 'Generate Quiz'
                : 'Generate Study Plan'}
          </button>
        </form>

        {error && <div style={styles.errorBox}>{error}</div>}

        {mode === 'quiz' ? this.renderQuizSection() : this.renderStudyPlanSection()}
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
    marginBottom: '16px'
  },
  tabs: {
    display: 'flex',
    gap: '8px',
    marginBottom: '16px'
  },
  tab: {
    padding: '8px 16px',
    border: '1px solid #d1d5db',
    borderRadius: '6px',
    background: '#f9fafb',
    cursor: 'pointer'
  },
  activeTab: {
    padding: '8px 16px',
    border: '1px solid #2563eb',
    borderRadius: '6px',
    background: '#2563eb',
    color: '#fff',
    fontWeight: 600,
    cursor: 'pointer'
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
    padding: '10px 16px',
    border: '1px solid #2563eb',
    borderRadius: '6px',
    background: '#fff',
    color: '#2563eb',
    fontWeight: 600,
    cursor: 'pointer'
  },
  errorBox: {
    marginTop: '12px',
    padding: '10px 12px',
    borderRadius: '6px',
    background: '#fef2f2',
    border: '1px solid #fecaca',
    color: '#b91c1c',
    fontSize: '14px'
  },
  resultSection: {
    marginTop: '20px',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px'
  },
  metaBar: {
    display: 'flex',
    justifyContent: 'space-between',
    fontSize: '13px',
    color: '#4b5563'
  },
  scoreBanner: {
    padding: '12px 16px',
    borderRadius: '8px',
    background: '#eff6ff',
    border: '1px solid #bfdbfe',
    color: '#1e40af',
    fontSize: '16px'
  },
  card: {
    padding: '16px',
    border: '1px solid #e5e7eb',
    borderRadius: '8px',
    background: '#ffffff'
  },
  questionText: {
    marginTop: 0,
    fontWeight: 600
  },
  optionsList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px'
  },
  optionBtn: {
    textAlign: 'left',
    padding: '10px 12px',
    border: '1px solid #d1d5db',
    borderRadius: '6px',
    background: '#f9fafb',
    cursor: 'pointer'
  },
  selectedOption: {
    borderColor: '#2563eb',
    background: '#eff6ff',
    fontWeight: 500
  },
  correctOption: {
    borderColor: '#16a34a',
    background: '#dcfce7',
    color: '#166534',
    fontWeight: 600
  },
  wrongOption: {
    borderColor: '#dc2626',
    background: '#fee2e2',
    color: '#991b1b'
  },
  explanation: {
    marginTop: '10px',
    marginBottom: 0,
    fontSize: '14px',
    color: '#374151',
    background: '#f3f4f6',
    padding: '8px 10px',
    borderRadius: '6px'
  },
  stepHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '8px'
  },
  badge: {
    fontSize: '12px',
    padding: '2px 8px',
    borderRadius: '999px',
    background: '#e0e7ff',
    color: '#3730a3',
    fontWeight: 600
  },
  focusList: {
    margin: 0,
    paddingLeft: '20px',
    lineHeight: 1.6
  }
};

export default StudyAssistant;
