import React, { useState, useEffect, useRef } from 'react';
import { Calendar, Clock, Users, Check, Copy, ArrowRight, Share2, Plus, RefreshCw, ChevronLeft, ChevronRight, Hand, PenTool, Lightbulb, Edit3, X, AlertCircle } from 'lucide-react';

// --- 유틸리티 함수 ---
const generateTimeSlots = (startHour, endHour) => {
  const slots = [];
  for (let i = startHour; i <= endHour; i++) {
    slots.push(`${i.toString().padStart(2, '0')}:00`);
    slots.push(`${i.toString().padStart(2, '0')}:30`);
  }
  return slots;
};

const formatDate = (dateStr) => {
  const date = new Date(dateStr);
  const days = ['일', '월', '화', '수', '목', '금', '토'];
  return `${date.getMonth() + 1}/${date.getDate()} (${days[date.getDay()]})`;
};

const getDayName = (dateStr) => {
    const date = new Date(dateStr);
    const days = ['일', '월', '화', '수', '목', '금', '토'];
    return days[date.getDay()];
}

const getDateDay = (dateStr) => {
    const date = new Date(dateStr);
    return date.getDate();
}


// --- 메인 컴포넌트 ---
export default function App() {
  // 앱 상태: 'create' (호스트 설정), 'share' (공유 대기), 'vote' (게스트 투표), 'result' (결과)
  const [step, setStep] = useState('create');
  
  // [NEW] 약속 고유 ID (이름이 같아도 구별하기 위함)
  const [meetingId, setMeetingId] = useState('');

  // 회의 설정 데이터
  const [meetingTitle, setMeetingTitle] = useState('');
  const [selectedDates, setSelectedDates] = useState([]);
  const [startTime, setStartTime] = useState(9); // 9시
  const [endTime, setEndTime] = useState(22); // 22시
  
  // 참여자 데이터
  const [participants, setParticipants] = useState([]);
  const [currentUser, setCurrentUser] = useState('');
  const [currentVotes, setCurrentVotes] = useState(new Set()); // 현재 유저가 선택한 시간 슬롯들 (Set)

  // 롱프레스(꾹 누르기) 관련 상태 및 Refs
  const longPressTimer = useRef(null);
  const isLongPressActive = useRef(false);
  const [isDragActive, setIsDragActive] = useState(false); // UI 피드백용 상태

  // 결과 화면에서 선택된 슬롯 (상세보기용)
  const [focusedSlot, setFocusedSlot] = useState(null); // { date, time, names }

  // 유효성 검사 에러 상태 및 Refs
  const [errors, setErrors] = useState({}); // { title: boolean, dates: boolean, name: boolean }
  const titleRef = useRef(null);
  const calendarRef = useRef(null);
  const nameRef = useRef(null);

  // 로컬 기기 사용자 기억하기
  const [localUserName, setLocalUserName] = useState('');

  // 초기 로드 시 로컬 스토리지 확인
  useEffect(() => {
    const savedName = localStorage.getItem('wemeet_last_name');
    if (savedName) {
        setLocalUserName(savedName);
    }
  }, []);

  // [NEW] 전체 데이터 초기화 함수 (새로 만들기 시 호출)
  const handleReset = (skipConfirm = false) => {
    // 데이터가 있고, 명시적으로 스킵하지 않았다면 확인 받기
    // 단, skipConfirm이 true면 묻지 않고 바로 초기화 (결과 페이지 버튼 등)
    if (!skipConfirm && (meetingTitle || selectedDates.length > 0 || participants.length > 0)) {
        // eslint-disable-next-line no-restricted-globals
        if (!window.confirm("작성 중인 내용이 초기화됩니다. 새로운 약속을 만드시겠습니까?")) {
            return;
        }
    }

    setStep('create');
    setMeetingId('');
    setMeetingTitle('');
    setSelectedDates([]);
    setStartTime(9);
    setEndTime(22);
    setParticipants([]);
    setCurrentUser('');
    setCurrentVotes(new Set());
    setErrors({});
  };


  // --- 1. 날짜/시간 선택 핸들러 (호스트) ---
  const toggleDate = (date) => {
    const dateStr = date.toISOString().split('T')[0];
    setSelectedDates(prev => {
      const newDates = prev.includes(dateStr) 
        ? prev.filter(d => d !== dateStr).sort() 
        : [...prev, dateStr].sort();
      
      // 에러가 떠있는 상태에서 날짜를 선택하면 에러 해제
      if (newDates.length > 0 && errors.dates) {
          setErrors(prevErr => ({ ...prevErr, dates: false }));
      }
      return newDates;
    });
  };

  // 달력 생성용
  const today = new Date();
  const [currentMonth, setCurrentMonth] = useState(today.getMonth());
  const [currentYear, setCurrentYear] = useState(today.getFullYear());

  const getDaysInMonth = (year, month) => new Date(year, month + 1, 0).getDate();
  const getFirstDayOfMonth = (year, month) => new Date(year, month, 1).getDay();

  const handleMonthChange = (delta) => {
    let newMonth = currentMonth + delta;
    let newYear = currentYear;
    if (newMonth > 11) { newMonth = 0; newYear++; }
    else if (newMonth < 0) { newMonth = 11; newYear--; }
    setCurrentMonth(newMonth);
    setCurrentYear(newYear);
  };

  // --- 2. 투표 로직 (게스트) ---
  const timeSlots = generateTimeSlots(startTime, endTime);
  const isDragging = useRef(false);
  const dragMode = useRef('add'); // 'add' or 'remove'

  // PC 마우스 이벤트
  const handleMouseDown = (slotId) => {
    isDragging.current = true;
    updateVote(slotId);
  };

  const handleMouseEnter = (slotId) => {
    if (!isDragging.current) return;
    updateVote(slotId, true); // true = 드래그 중인 상태
  };

  const handleMouseUp = () => {
    isDragging.current = false;
    clearLongPress();
  };

  // 투표 상태 업데이트 공통 함수
  const updateVote = (slotId, isDrag = false) => {
    setCurrentVotes(prev => {
        const newVotes = new Set(prev);
        
        // 드래그 시작 시 모드 결정 (이미 선택된거면 해제모드, 아니면 선택모드)
        if (!isDrag) {
             if (prev.has(slotId)) {
                dragMode.current = 'remove';
             } else {
                dragMode.current = 'add';
             }
        }

        if (dragMode.current === 'add') {
            newVotes.add(slotId);
        } else {
            newVotes.delete(slotId);
        }
        return newVotes;
    });
  };

  // --- 모바일 롱프레스 & 터치 로직 ---
  
  const clearLongPress = () => {
      if (longPressTimer.current) {
          clearTimeout(longPressTimer.current);
          longPressTimer.current = null;
      }
      isLongPressActive.current = false;
      isDragging.current = false;
      setIsDragActive(false);
  };

  const handleTouchStart = (slotId) => {
      isDragging.current = false; // 일단 드래그 아님
      isLongPressActive.current = false;

      // 500ms 동안 누르고 있으면 롱프레스 발동
      longPressTimer.current = setTimeout(() => {
          isLongPressActive.current = true;
          isDragging.current = true;
          setIsDragActive(true); // UI 피드백 (진동 효과 등)
          
          // 햅틱 피드백 (지원 기기만)
          if (window.navigator && window.navigator.vibrate) {
              window.navigator.vibrate(50);
          }
          
          // 롱프레스 시점의 슬롯 선택 처리
          updateVote(slotId); 
      }, 400); // 0.4초
  };

  const handleTouchMove = (e) => {
    // 롱프레스가 발동된 상태라면 -> 드래그로 간주하고 선택 로직 실행
    if (isLongPressActive.current) {
        // 스크롤 방지 (브라우저 기본 동작 막기)
        if(e.cancelable) e.preventDefault(); 
        
        const touch = e.touches[0];
        const element = document.elementFromPoint(touch.clientX, touch.clientY);
        if (element && element.dataset.slotId) {
            updateVote(element.dataset.slotId, true);
        }
    } else {
        // 롱프레스 발동 전에 움직이면 -> 스크롤 의도이므로 타이머 취소
        clearLongPress();
    }
  };

  const handleTouchEnd = () => {
      clearLongPress();
  };


  // [STEP 1] 검증 및 약속 생성 (ID 발급)
  const handleCreateStep = () => {
    const newErrors = {};
    let firstErrorRef = null;

    if (!meetingTitle.trim()) {
        newErrors.title = true;
        firstErrorRef = titleRef;
    }

    if (selectedDates.length === 0) {
        newErrors.dates = true;
        if (!firstErrorRef) firstErrorRef = calendarRef;
    }

    setErrors(newErrors);

    if (Object.keys(newErrors).length > 0) {
        // 에러가 있는 곳으로 스크롤 및 애니메이션
        if (firstErrorRef && firstErrorRef.current) {
            firstErrorRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
            firstErrorRef.current.classList.add('animate-shake');
            setTimeout(() => firstErrorRef.current.classList.remove('animate-shake'), 500);
            if (firstErrorRef === titleRef) firstErrorRef.current.focus();
        }
        return;
    }

    // [NEW] 고유 ID 생성 (이름이 같아도 구분됨)
    const newId = Math.random().toString(36).substr(2, 9);
    setMeetingId(newId);
    
    // 이 시점에서 기존 참여자 데이터가 있다면 날려버림 (새 약속이므로)
    setParticipants([]); 

    setStep('share');
  };

  // [STEP 3] 검증 및 제출 (수정/생성 통합)
  const submitVote = () => {
    if (!currentUser.trim()) {
      setErrors({ name: true });
      if (nameRef.current) {
          nameRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
          nameRef.current.focus();
          nameRef.current.classList.add('animate-shake');
          setTimeout(() => nameRef.current.classList.remove('animate-shake'), 500);
      }
      return;
    }

    // 기존 참가자인지 확인
    const existingIndex = participants.findIndex(p => p.name === currentUser);
    
    let newParticipants = [...participants];
    let newColor = getRandomColor();

    if (existingIndex >= 0) {
        // 수정: 기존 컬러 유지하고 투표 정보만 업데이트
        newColor = participants[existingIndex].color;
        newParticipants[existingIndex] = {
            name: currentUser,
            votes: Array.from(currentVotes),
            color: newColor
        };
    } else {
        // 신규 추가
        newParticipants.push({
            name: currentUser,
            votes: Array.from(currentVotes),
            color: newColor
        });
    }

    // 로컬 스토리지에 이름 저장 (기기 기억용)
    localStorage.setItem('wemeet_last_name', currentUser);
    setLocalUserName(currentUser);

    setParticipants(newParticipants);
    setStep('result');
    
    // 상태 초기화
    setCurrentUser('');
    setCurrentVotes(new Set());
  };

  // [STEP 3] 이름 입력 시 기존 데이터 자동 로드 (이름 일치 시)
  useEffect(() => {
    if (step === 'vote' && currentUser) {
        const match = participants.find(p => p.name === currentUser);
        if (match) {
            // 기존 데이터가 있으면 불러옴
            setCurrentVotes(new Set(match.votes));
        }
    }
  }, [currentUser, step, participants]);

  // [STEP 4 -> 3] 수정 모드로 진입 함수
  const handleModifyMode = () => {
      // 1. 로컬 스토리지 이름이 있고
      // 2. 그 이름이 현재 참가자 목록에 있다면
      const targetName = localUserName;
      const match = participants.find(p => p.name === targetName);

      if (match) {
          setCurrentUser(match.name);
          setCurrentVotes(new Set(match.votes));
          setStep('vote');
      } else {
          // 이름은 저장되어있는데 목록에 없으면(방이 초기화됐거나 등), 그냥 빈 상태로 이동
          setCurrentUser(targetName);
          setStep('vote');
      }
  };

  // --- 3. 결과 계산 로직 ---
  const getHeatmapData = () => {
    const map = {}; 
    selectedDates.forEach(date => {
      timeSlots.forEach(time => {
        map[`${date}|${time}`] = { count: 0, names: [], opacity: 0 };
      });
    });

    participants.forEach(p => {
      p.votes.forEach(slot => {
        if (map[slot]) {
          map[slot].count += 1;
          map[slot].names.push(p.name);
        }
      });
    });

    const maxVotes = participants.length || 1;
    Object.keys(map).forEach(key => {
        map[key].opacity = map[key].count / maxVotes;
    });

    return map;
  };

  const heatmap = getHeatmapData();

  // --- 3.5 투표 화면용 '다른 사람 현황' 계산 로직 ---
  const getOthersHeatmapData = () => {
      const map = {};
      selectedDates.forEach(date => {
        timeSlots.forEach(time => {
            map[`${date}|${time}`] = { count: 0, opacity: 0 };
        });
      });
      
      const otherParticipants = participants.filter(p => p.name !== currentUser);
      
      otherParticipants.forEach(p => {
          p.votes.forEach(slot => {
              if(map[slot]) {
                  map[slot].count += 1;
              }
          });
      });

      const maxVotes = otherParticipants.length || 1;
      Object.keys(map).forEach(key => {
          map[key].opacity = map[key].count / maxVotes;
      });

      return map;
  };
  
  const othersHeatmap = step === 'vote' ? getOthersHeatmapData() : {};


  const getRandomColor = () => {
    const colors = ['#FFADAD', '#FFD6A5', '#FDFFB6', '#CAFFBF', '#9BF6FF', '#A0C4FF', '#BDB2FF', '#FFC6FF'];
    return colors[Math.floor(Math.random() * colors.length)];
  };

  const renderCalendar = () => {
    const daysInMonth = getDaysInMonth(currentYear, currentMonth);
    const firstDay = getFirstDayOfMonth(currentYear, currentMonth);
    const days = [];

    for (let i = 0; i < firstDay; i++) {
      days.push(<div key={`empty-${i}`} className="p-2"></div>);
    }

    for (let i = 1; i <= daysInMonth; i++) {
      const date = new Date(currentYear, currentMonth, i);
      const dateStr = date.toISOString().split('T')[0];
      const isSelected = selectedDates.includes(dateStr);
      const isPast = date < new Date().setHours(0,0,0,0);

      days.push(
        <button
          key={dateStr}
          onClick={() => !isPast && toggleDate(date)}
          disabled={isPast}
          className={`
            w-full aspect-square flex items-center justify-center rounded-full text-sm font-medium transition-all
            ${isSelected ? 'bg-indigo-600 text-white shadow-md transform scale-105' : 'hover:bg-indigo-100 text-gray-700'}
            ${isPast ? 'opacity-30 cursor-not-allowed' : 'cursor-pointer'}
          `}
        >
          {i}
        </button>
      );
    }
    return days;
  };

  // --- 화면 렌더링 ---
  return (
    <div className="min-h-screen bg-gray-50 flex flex-col items-center font-sans text-gray-800 selection:bg-indigo-100">
      
      {/* 헤더 */}
      <header className="w-full bg-white shadow-sm p-4 sticky top-0 z-50">
        <div className="max-w-md mx-auto flex justify-between items-center">
            {/* 로고 클릭 시에도 초기화 확인 */}
            <h1 className="text-xl font-bold text-indigo-600 flex items-center gap-2 cursor-pointer" onClick={() => handleReset(false)}>
                <Calendar className="w-6 h-6" />
                우리 언제 만나
            </h1>
            {step === 'result' && (
                 <button onClick={() => setStep('vote')} className="text-sm bg-indigo-50 text-indigo-600 px-3 py-1 rounded-full font-medium">
                    + 참여하기
                 </button>
            )}
        </div>
      </header>

      <main className="w-full max-w-md flex-1 p-6 pb-20">
        
        {/* STEP 1: 방 만들기 */}
        {step === 'create' && (
          <div className="space-y-8 animate-fade-in-up">
            <div className="text-center space-y-2">
                <h2 className="text-2xl font-bold text-gray-900">새로운 약속 잡기</h2>
                <p className="text-gray-500">후보 날짜와 시간대를 선택해주세요.</p>
            </div>

            <div className="bg-white p-6 rounded-3xl shadow-lg space-y-6 border border-gray-100">
                <div>
                    <label className="block text-sm font-bold text-gray-700 mb-2">
                        약속 이름 <span className="text-red-500">*</span>
                    </label>
                    <input 
                        ref={titleRef}
                        type="text" 
                        placeholder="예: 신년회, 동기모임" 
                        className={`w-full p-3 bg-gray-50 rounded-xl border transition-all outline-none 
                            ${errors.title 
                                ? 'border-red-300 ring-2 ring-red-200 bg-red-50 animate-pulse' 
                                : 'border-transparent focus:ring-2 focus:ring-indigo-500'
                            }
                        `}
                        value={meetingTitle}
                        onChange={(e) => {
                            setMeetingTitle(e.target.value);
                            if(errors.title) setErrors(prev => ({...prev, title: false}));
                        }}
                    />
                    {errors.title && <p className="text-red-500 text-xs mt-1 font-medium ml-1">⚠️ 약속 이름을 입력해주세요.</p>}
                </div>

                {/* 달력 */}
                <div ref={calendarRef} className={`rounded-2xl p-2 transition-colors ${errors.dates ? 'bg-red-50 ring-2 ring-red-100' : ''}`}>
                    <div className="flex justify-between items-center mb-4 px-2 pt-2">
                        <label className="text-sm font-bold text-gray-700">
                            날짜 선택 <span className="text-red-500">*</span>
                        </label>
                        <div className="flex gap-2 items-center text-sm font-medium text-gray-600">
                            <button onClick={() => handleMonthChange(-1)} className="p-1 hover:bg-gray-100 rounded"><ChevronLeft size={16}/></button>
                            <span>{currentYear}년 {currentMonth + 1}월</span>
                            <button onClick={() => handleMonthChange(1)} className="p-1 hover:bg-gray-100 rounded"><ChevronRight size={16}/></button>
                        </div>
                    </div>
                    <div className="grid grid-cols-7 gap-1 text-center mb-2 text-xs font-bold text-gray-400">
                        <span className="text-red-400">일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span className="text-blue-400">토</span>
                    </div>
                    <div className="grid grid-cols-7 gap-1">
                        {renderCalendar()}
                    </div>
                    {errors.dates && <p className="text-red-500 text-xs mt-2 font-medium text-center">⚠️ 날짜를 하루 이상 선택해주세요.</p>}
                </div>

                {/* 시간 범위 슬라이더 */}
                <div>
                    <label className="block text-sm font-bold text-gray-700 mb-2">시간 범위</label>
                    <div className="flex items-center gap-4 bg-gray-50 p-4 rounded-xl">
                        <div className="flex-1">
                            <span className="text-xs text-gray-500 block mb-1">시작</span>
                            <select 
                                value={startTime} 
                                onChange={(e) => setStartTime(Number(e.target.value))}
                                className="w-full bg-white border border-gray-200 rounded-lg p-2 text-sm outline-none focus:border-indigo-500"
                            >
                                {Array.from({length: 24}).map((_, i) => (
                                    <option key={i} value={i} disabled={i >= endTime}>{i}시</option>
                                ))}
                            </select>
                        </div>
                        <span className="text-gray-300">~</span>
                        <div className="flex-1">
                            <span className="text-xs text-gray-500 block mb-1">종료</span>
                            <select 
                                value={endTime} 
                                onChange={(e) => setEndTime(Number(e.target.value))}
                                className="w-full bg-white border border-gray-200 rounded-lg p-2 text-sm outline-none focus:border-indigo-500"
                            >
                                {Array.from({length: 24}).map((_, i) => (
                                    <option key={i} value={i} disabled={i <= startTime}>{i}시</option>
                                ))}
                            </select>
                        </div>
                    </div>
                </div>

                <button 
                    onClick={handleCreateStep}
                    className="w-full bg-indigo-600 text-white py-4 rounded-2xl font-bold text-lg shadow-lg shadow-indigo-200 hover:bg-indigo-700 transition-all flex justify-center items-center gap-2"
                >
                    약속 만들기 <ArrowRight size={20}/>
                </button>
            </div>
          </div>
        )}

        {/* STEP 2: 공유하기 (시뮬레이션) */}
        {step === 'share' && (
            <div className="flex flex-col items-center justify-center h-full space-y-8 animate-fade-in-up py-10">
                <div className="bg-green-100 p-6 rounded-full text-green-600 mb-4 animate-bounce-soft">
                    <Check size={48} />
                </div>
                <h2 className="text-2xl font-bold text-gray-900 text-center">
                    약속이 생성되었어요!<br/>
                    친구들에게 링크를 공유하세요.
                </h2>
                
                <div className="w-full bg-white p-4 rounded-2xl border border-gray-200 flex items-center justify-between shadow-sm">
                    {/* [NEW] 고유 ID를 포함한 링크 표시 */}
                    <span className="text-gray-500 text-sm truncate flex-1 mr-4">https://wemeet.com/{meetingId || 'demo'}</span>
                    <button className="text-indigo-600 font-bold text-sm flex items-center gap-1 hover:bg-indigo-50 p-2 rounded-lg transition-colors">
                        <Copy size={16}/> 복사
                    </button>
                </div>

                <div className="w-full space-y-3">
                    <button 
                        onClick={() => setStep('vote')}
                        className="w-full bg-indigo-600 text-white py-4 rounded-2xl font-bold text-lg shadow-lg hover:bg-indigo-700 transition-all"
                    >
                        내 시간 입력하러 가기
                    </button>
                    <button 
                        onClick={() => {
                            // 데모용 데이터 생성 시에도 현재 설정된 날짜/시간 기반으로 생성
                            const demoDate = selectedDates[0];
                            if (demoDate) {
                                setParticipants([
                                    { name: "김철수", votes: [`${demoDate}|${String(startTime).padStart(2,'0')}:00`, `${demoDate}|${String(startTime).padStart(2,'0')}:30`], color: getRandomColor() },
                                    { name: "이영희", votes: [`${demoDate}|${String(startTime).padStart(2,'0')}:00`], color: getRandomColor() }
                                ]);
                            }
                            setStep('result');
                        }}
                        className="w-full bg-white text-gray-600 border border-gray-200 py-4 rounded-2xl font-bold text-lg hover:bg-gray-50 transition-all"
                    >
                         결과 페이지 미리보기
                    </button>
                </div>
            </div>
        )}

        {/* STEP 3: 투표하기 */}
        {step === 'vote' && (
            <div className="space-y-4 animate-fade-in-up" 
                onMouseUp={handleMouseUp} 
                onTouchEnd={handleTouchEnd}
            > 
                <div className="bg-white p-5 rounded-3xl shadow-sm border border-gray-100">
                    <h2 className="text-xl font-bold text-gray-900 mb-1">{meetingTitle}</h2>
                    <p className="text-gray-500 text-sm">가능한 시간을 선택해주세요.</p>
                </div>

                <div className="sticky top-20 z-40 bg-gray-50 pb-2 space-y-3">
                     <div>
                        <label className="block text-xs font-bold text-gray-700 mb-1 ml-1">
                            참여자 이름 <span className="text-red-500">*</span>
                        </label>
                        <input 
                            ref={nameRef}
                            type="text" 
                            placeholder="이름을 입력하세요" 
                            className={`w-full p-4 bg-white rounded-2xl border shadow-sm outline-none font-bold text-lg text-center transition-all
                                ${errors.name 
                                    ? 'border-red-300 ring-4 ring-red-100 bg-red-50 animate-pulse' 
                                    : 'border-gray-200 focus:ring-2 focus:ring-indigo-500'
                                }
                            `}
                            value={currentUser}
                            onChange={(e) => {
                                setCurrentUser(e.target.value);
                                if(errors.name) setErrors(prev => ({...prev, name: false}));
                            }}
                        />
                        {errors.name && <p className="text-red-500 text-xs mt-2 text-center font-bold">⚠️ 이름을 먼저 입력해주세요!</p>}
                        
                        {/* 기존 사용자 감지 메시지 */}
                        {currentUser && participants.some(p => p.name === currentUser) && (
                             <p className="text-indigo-600 text-xs mt-2 text-center font-bold animate-fade-in-up">
                                👋 기존 참가자 '{currentUser}'님의 시간을 불러왔습니다.
                             </p>
                        )}
                     </div>
                    
                    {/* 사용 가이드 메시지 */}
                    <div className="flex items-center justify-center gap-2 text-sm text-gray-600 bg-gray-100 p-3 rounded-xl animate-pulse-fast">
                        <Lightbulb size={16} className="text-yellow-500" />
                        <span className="font-medium text-xs">
                            초록색은 다른 사람이 가능한 시간, 숫자는 인원수입니다.
                            <br/>
                            <span className="font-bold underline text-indigo-600">꾹- 눌러서</span> 내 시간을 선택하세요!
                        </span>
                    </div>
                </div>

                <div className="bg-white rounded-3xl shadow-lg border border-gray-200 overflow-hidden select-none">
                     {/* 그리드 헤더 (날짜) */}
                     <div className="flex border-b border-gray-100 sticky top-0 bg-white z-10">
                        <div className="w-14 flex-shrink-0 bg-gray-50 border-r border-gray-100"></div>
                        {selectedDates.map(date => (
                            <div key={date} className="flex-1 py-3 text-center border-r border-gray-100 last:border-r-0">
                                <div className="text-xs text-gray-400">{getDayName(date)}</div>
                                <div className="text-sm font-bold text-gray-800">{getDateDay(date)}</div>
                            </div>
                        ))}
                    </div>

                    {/* 그리드 바디 (시간 슬롯) */}
                    <div 
                        className="relative"
                        onTouchMove={handleTouchMove}
                    >
                        {timeSlots.map((time, idx) => (
                            <div key={time} className="flex h-8 border-b border-gray-50 last:border-b-0">
                                {/* 시간 라벨 */}
                                <div className="w-14 flex-shrink-0 flex items-start justify-center text-[10px] text-gray-400 font-medium pt-1 bg-gray-50 border-r border-gray-100">
                                    {time.endsWith('00') ? time.split(':')[0] + '시' : ''}
                                </div>
                                {/* 날짜별 슬롯 */}
                                {selectedDates.map(date => {
                                    const slotId = `${date}|${time}`;
                                    const isSelected = currentVotes.has(slotId);
                                    
                                    // 다른 사람들 현황 계산
                                    const othersData = othersHeatmap[slotId] || { count: 0, opacity: 0 };
                                    const othersCount = othersData.count;
                                    
                                    const baseBgColor = othersCount > 0 
                                        ? `rgba(16, 185, 129, ${0.1 + (othersData.opacity * 0.4)})` // Emerald Green tint
                                        : 'white';
                                    
                                    return (
                                        <div 
                                            key={slotId}
                                            data-slot-id={slotId}
                                            onMouseDown={() => handleMouseDown(slotId)} 
                                            onMouseEnter={() => handleMouseEnter(slotId)}
                                            onTouchStart={() => handleTouchStart(slotId)}
                                            
                                            className={`flex-1 border-r border-gray-50 last:border-r-0 transition-all cursor-pointer relative duration-200 flex items-center justify-center
                                                ${!isSelected ? 'hover:bg-gray-50' : ''}
                                                ${isDragActive ? 'opacity-90' : ''}
                                                ${isSelected ? 'ring-2 ring-inset ring-indigo-600 bg-indigo-50/50' : ''} 
                                            `}
                                            style={{ backgroundColor: isSelected ? undefined : baseBgColor }} 
                                        >
                                            {/* 다른 사람들 인원수 표시 */}
                                            {othersCount > 0 && !isSelected && (
                                                <span className="text-[10px] font-bold text-emerald-600/70 select-none">
                                                    {othersCount}
                                                </span>
                                            )}

                                            {/* 내 선택 표시 */}
                                            {isSelected && (
                                                <>
                                                    <div className="absolute inset-0 bg-indigo-500/20 animate-pulse-fast"></div>
                                                    <Check size={14} className="text-indigo-600 relative z-10" strokeWidth={3} />
                                                    {othersCount > 0 && (
                                                        <span className="absolute bottom-0.5 right-0.5 text-[8px] font-bold text-indigo-400">
                                                            +{othersCount}
                                                        </span>
                                                    )}
                                                </>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        ))}
                    </div>
                </div>

                <button 
                    onClick={submitVote}
                    className="w-full bg-indigo-600 text-white py-4 rounded-2xl font-bold text-lg shadow-lg hover:bg-indigo-700 transition-all fixed bottom-6 left-1/2 transform -translate-x-1/2 max-w-sm w-[90%]"
                >
                    {participants.some(p => p.name === currentUser) ? '수정 완료' : '선택 완료'}
                </button>
                <div className="h-20"></div> {/* 하단 여백 */}
            </div>
        )}

        {/* STEP 4: 결과 보기 */}
        {step === 'result' && (
            <div className="space-y-6 animate-fade-in-up">
                <div className="bg-white p-6 rounded-3xl shadow-sm border border-gray-100 text-center">
                    <h2 className="text-xl font-bold text-gray-900 mb-2">{meetingTitle} 결과</h2>
                    <div className="flex justify-center -space-x-2 mb-4">
                        {participants.map((p, i) => (
                            <div key={i} className="w-8 h-8 rounded-full border-2 border-white flex items-center justify-center text-xs font-bold text-white shadow-sm" style={{backgroundColor: p.color || '#ddd'}}>
                                {p.name[0]}
                            </div>
                        ))}
                        <div className="w-8 h-8 rounded-full border-2 border-white bg-gray-100 flex items-center justify-center text-xs text-gray-500">
                           <Users size={12}/>
                        </div>
                    </div>
                    <p className="text-sm text-gray-500">총 {participants.length}명이 참여했습니다.</p>
                </div>

                <div className="bg-white rounded-3xl shadow-lg border border-gray-200 overflow-hidden relative">
                     {/* 그리드 안내 팁 */}
                     <div className="bg-indigo-50 text-indigo-700 text-xs p-2 text-center font-bold">
                        💡 시간을 눌러서 누가 가능한지 확인하세요!
                     </div>

                     {/* 그리드 헤더 */}
                     <div className="flex border-b border-gray-100 sticky top-0 bg-white z-10">
                        <div className="w-14 flex-shrink-0 bg-gray-50 border-r border-gray-100"></div>
                        {selectedDates.map(date => (
                            <div key={date} className="flex-1 py-3 text-center border-r border-gray-100">
                                <div className="text-xs text-gray-400">{getDayName(date)}</div>
                                <div className="text-sm font-bold text-gray-800">{getDateDay(date)}</div>
                            </div>
                        ))}
                    </div>

                    {/* 히트맵 바디 */}
                    <div className="relative">
                        {timeSlots.map((time) => (
                            <div key={time} className="flex h-8 border-b border-gray-50">
                                <div className="w-14 flex-shrink-0 flex items-start justify-center text-[10px] text-gray-400 font-medium pt-1 bg-gray-50 border-r border-gray-100">
                                    {time.endsWith('00') ? time.split(':')[0] : ''}
                                </div>
                                {selectedDates.map(date => {
                                    const slotId = `${date}|${time}`;
                                    const data = heatmap[slotId];
                                    const count = data.count;
                                    const opacity = data.opacity; // 0 ~ 1
                                    
                                    const backgroundColor = count > 0 
                                        ? `rgba(79, 70, 229, ${0.15 + (opacity * 0.85)})` 
                                        : 'transparent';
                                    
                                    const textColor = opacity > 0.6 ? 'white' : 'rgba(79, 70, 229, 1)';

                                    return (
                                        <div 
                                            key={slotId}
                                            onClick={() => setFocusedSlot({ date, time, names: data.names })}
                                            className="flex-1 border-r border-gray-50 flex items-center justify-center relative cursor-pointer active:bg-gray-100"
                                            style={{ backgroundColor }}
                                        >
                                            {count > 0 && (
                                                <span className={`text-xs font-bold`} style={{color: textColor}}>
                                                    {count}
                                                </span>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        ))}
                    </div>
                </div>
                
                <div className="space-y-3">
                    {/* 내 시간 수정하기 버튼 (기기 정보 OR 이름 정보로 노출) */}
                    {localUserName && participants.some(p => p.name === localUserName) && (
                        <button 
                            type="button"
                            onClick={handleModifyMode}
                            className="w-full bg-white border-2 border-indigo-600 text-indigo-600 py-3 rounded-xl font-bold text-sm hover:bg-indigo-50 flex items-center justify-center gap-2"
                        >
                            <Edit3 size={16}/> 내 시간 수정하기 ({localUserName})
                        </button>
                    )}

                    <div className="flex gap-2">
                        {/* [NEW] 새로 만들기 클릭 시 초기화 핸들러 호출 - 즉시 초기화 (skipConfirm=true) */}
                        <button 
                            type="button"
                            onClick={() => handleReset(true)}
                            className="flex-1 bg-white border border-gray-200 text-gray-700 py-3 rounded-xl font-bold text-sm hover:bg-gray-50"
                        >
                            새로 만들기
                        </button>
                        <button type="button" className="flex-1 bg-indigo-600 text-white py-3 rounded-xl font-bold text-sm hover:bg-indigo-700 flex items-center justify-center gap-2">
                            <Share2 size={16}/> 결과 공유
                        </button>
                    </div>
                </div>
            </div>
        )}
        
        {/* 결과 상세 보기 팝업 (모바일 친화적) */}
        {focusedSlot && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4" onClick={() => setFocusedSlot(null)}>
                <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xs p-6 animate-fade-in-up" onClick={e => e.stopPropagation()}>
                    <div className="flex justify-between items-center mb-4">
                        <h3 className="text-lg font-bold text-gray-900">
                             {formatDate(focusedSlot.date)} {focusedSlot.time}
                        </h3>
                        <button onClick={() => setFocusedSlot(null)} className="p-1 rounded-full hover:bg-gray-100 text-gray-500">
                            <X size={20} />
                        </button>
                    </div>
                    
                    <div className="space-y-4">
                        <div>
                            <p className="text-xs font-bold text-indigo-600 mb-2">가능한 사람 ({focusedSlot.names.length})</p>
                            <div className="flex flex-wrap gap-2 max-h-40 overflow-y-auto">
                                {focusedSlot.names.length > 0 ? (
                                    focusedSlot.names.map(name => (
                                        <span key={name} className="px-3 py-1 bg-indigo-50 text-indigo-700 rounded-lg text-sm font-medium border border-indigo-100">
                                            {name}
                                        </span>
                                    ))
                                ) : (
                                    <span className="text-gray-400 text-sm w-full text-center py-2">가능한 사람이 없습니다.</span>
                                )}
                            </div>
                        </div>
                    </div>
                    <button 
                        onClick={() => setFocusedSlot(null)}
                        className="w-full mt-6 bg-indigo-600 text-white py-3 rounded-xl font-bold text-sm hover:bg-indigo-700"
                    >
                        확인
                    </button>
                </div>
            </div>
        )}

      </main>

      <style>{`
        @keyframes shake {
            0%, 100% { transform: translateX(0); }
            20%, 60% { transform: translateX(-5px); }
            40%, 80% { transform: translateX(5px); }
        }
        .animate-shake {
            animation: shake 0.4s cubic-bezier(.36,.07,.19,.97) both;
        }
        @keyframes fade-in-up {
            from { opacity: 0; transform: translateY(10px); }
            to { opacity: 1; transform: translateY(0); }
        }
        .animate-fade-in-up {
            animation: fade-in-up 0.4s ease-out forwards;
        }
        .animate-pulse-fast {
            animation: pulse 1s cubic-bezier(0.4, 0, 0.6, 1) infinite;
        }
        @keyframes bounce-soft {
             0%, 100% { transform: translateY(-5%); }
             50% { transform: translateY(0); }
        }
        .animate-bounce-soft {
            animation: bounce-soft 2s infinite;
        }
      `}</style>
    </div>
  );
}