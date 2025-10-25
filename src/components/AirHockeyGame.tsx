import { useRef, useEffect, useState } from 'react';
import { Hands, HAND_CONNECTIONS } from '@mediapipe/hands';
import { drawConnectors, drawLandmarks } from '@mediapipe/drawing_utils';
import { Camera } from '@mediapipe/camera_utils';

interface Puck {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
}

interface Paddle {
  x: number;
  y: number;
  width: number;
  height: number;
}

const AirHockeyGame = () => {
  const gameCanvasRef = useRef<HTMLCanvasElement>(null);
  const cameraCanvasRef = useRef<HTMLCanvasElement>(null);
  const webcamVideoRef = useRef<HTMLVideoElement>(null);
  
  const [score, setScore] = useState(0);
  const [aiScore, setAiScore] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [showCamera, setShowCamera] = useState(true);
  const [handTracking, setHandTracking] = useState(true);

  // Размеры поля
  const TABLE_WIDTH = 800;
  const TABLE_HEIGHT = 400;
  const GOAL_WIDTH = 20;
  const GOAL_HEIGHT = 120;

  // Игровые объекты
  const puckRef = useRef<Puck>({
    x: TABLE_WIDTH / 2,
    y: TABLE_HEIGHT / 2,
    vx: 3,
    vy: 2,
    radius: 12
  });

  const playerPaddleRef = useRef<Paddle>({
    x: 150,
    y: TABLE_HEIGHT / 2,
    width: 20,
    height: 80
  });

  const aiPaddleRef = useRef<Paddle>({
    x: TABLE_WIDTH - 150,
    y: TABLE_HEIGHT / 2,
    width: 20,
    height: 80
  });

  const goalScoredRef = useRef(false);
  const handsRef = useRef<Hands | null>(null);

  // Инициализация MediaPipe Hands
  useEffect(() => {
    if (!handTracking) return;

    const hands = new Hands({
      locateFile: (file: string) => {
        return `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`;
      }
    });

    hands.setOptions({
      maxNumHands: 1,
      modelComplexity: 1,
      minDetectionConfidence: 0.7,
      minTrackingConfidence: 0.5,
    });

    const onResults = (results: any) => {
      if (!cameraCanvasRef.current || !isPlaying) return;

      const ctx = cameraCanvasRef.current.getContext('2d');
      if (!ctx) return;

      // Очищаем canvas камеры
      ctx.clearRect(0, 0, cameraCanvasRef.current.width, cameraCanvasRef.current.height);
      
      // Рисуем изображение камеры
      ctx.drawImage(
        results.image, 
        0, 
        0, 
        cameraCanvasRef.current.width, 
        cameraCanvasRef.current.height
      );

      // Обрабатываем руку и обновляем клюшку
      if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
        const landmarks = results.multiHandLandmarks[0];
        
        // Отрисовываем landmarks руки
        drawConnectors(ctx, landmarks, HAND_CONNECTIONS, {
          color: '#00FF00',
          lineWidth: 2
        });
        drawLandmarks(ctx, landmarks, {
          color: '#FF0000',
          fillColor: '#FF0000',
          radius: 3
        });

        // Используем центр ладони (landmark 9) для более стабильного управления
        const palmBase = landmarks[9]; // Центр ладони
        if (palmBase) {
          // ЛОГИКА:
          // Координаты MediaPipe: 0-1, где (0,0) - левый верхний угол
          const handX = palmBase.x; // 0 = левый край, 1 = правый край
          const handY = palmBase.y; // 0 = верхний край, 1 = нижний край
          
          // ПРЕОБРАЗОВАНИЕ В КООРДИНАТЫ ИГРЫ:
          // X: handX (0-1) -> игровое поле (60 - TABLE_WIDTH/2-40)
          // Y: handY (0-1) -> игровое поле (60 - TABLE_HEIGHT-60)
          
          const minGameX = 60;
          const maxGameX = TABLE_WIDTH / 2 - 40;
          const minGameY = 60;
          const maxGameY = TABLE_HEIGHT - 60;
          
          // Прямое преобразование координат
          let gameX = handX * (maxGameX - minGameX) + minGameX;
          let gameY = handY * (maxGameY - minGameY) + minGameY;
          
          // УВЕЛИЧИВАЕМ ЧУВСТВИТЕЛЬНОСТЬ - умножаем на коэффициент
          const centerX = (minGameX + maxGameX) / 2;
          const centerY = (minGameY + maxGameY) / 2;
          
          // Сдвигаем координаты относительно центра для увеличения чувствительности
          gameX = centerX + (gameX - centerX) * 3.0;
          gameY = centerY + (gameY - centerY) * 3.0;
          
          // Ограничивание в пределах игровой зоны
          gameX = Math.max(minGameX, Math.min(maxGameX, gameX));
          gameY = Math.max(minGameY, Math.min(maxGameY, gameY));

          // Обновление позиции клюшки
          playerPaddleRef.current.x = gameX;
          playerPaddleRef.current.y = gameY;
        }
      }
    };

    hands.onResults(onResults);

    let camera: Camera | null = null;
    
    if (webcamVideoRef.current) {
      camera = new Camera(webcamVideoRef.current, {
        onFrame: async () => {
          if (webcamVideoRef.current) {
            await hands.send({ image: webcamVideoRef.current });
          }
        },
        width: 320,
        height: 240
      });
      camera.start();
    }

    handsRef.current = hands;

    return () => {
      if (camera) {
        camera.stop();
      }
      hands.close();
    };
  }, [handTracking, isPlaying]);

  // Игровой цикл
  useEffect(() => {
    let animationId: number;

    const gameLoop = () => {
      if (isPlaying) {
        updateGame();
        renderGame();
      }
      animationId = requestAnimationFrame(gameLoop);
    };

    gameLoop();

    return () => {
      cancelAnimationFrame(animationId);
    };
  }, [isPlaying]);

  const updateGame = () => {
    updatePuck();
    updateAIPaddle();
    checkCollisions();
    checkGoals();
  };

  const updatePuck = () => {
    const puck = puckRef.current;
    
    puck.x += puck.vx;
    puck.y += puck.vy;

    // Отскок шайбы от бортов
    if (puck.y - puck.radius <= 0) {
      puck.y = puck.radius;
      puck.vy = -puck.vy * 0.9;
    } else if (puck.y + puck.radius >= TABLE_HEIGHT) {
      puck.y = TABLE_HEIGHT - puck.radius;
      puck.vy = -puck.vy * 0.9;
    }

    const inLeftGoal = puck.y >= (TABLE_HEIGHT - GOAL_HEIGHT) / 2 && 
                       puck.y <= (TABLE_HEIGHT + GOAL_HEIGHT) / 2;
    const inRightGoal = puck.y >= (TABLE_HEIGHT - GOAL_HEIGHT) / 2 && 
                        puck.y <= (TABLE_HEIGHT + GOAL_HEIGHT) / 2;

    if (puck.x - puck.radius <= 0 && !inLeftGoal) {
      puck.x = puck.radius;
      puck.vx = -puck.vx * 0.9;
    }
    
    if (puck.x + puck.radius >= TABLE_WIDTH && !inRightGoal) {
      puck.x = TABLE_WIDTH - puck.radius;
      puck.vx = -puck.vx * 0.9;
    }

    puck.vx *= 0.998;
    puck.vy *= 0.998;
  };

  const updateAIPaddle = () => {
    const aiPaddle = aiPaddleRef.current;
    const puck = puckRef.current;

    const targetY = puck.y;
    const diffY = targetY - aiPaddle.y;
    
    aiPaddle.y += diffY * 0.1;
    aiPaddle.y = Math.max(60, Math.min(TABLE_HEIGHT - 60, aiPaddle.y));
    aiPaddle.x = TABLE_WIDTH - 150;
  };

  const checkCollisions = () => {
    const puck = puckRef.current;
    const playerPaddle = playerPaddleRef.current;
    const aiPaddle = aiPaddleRef.current;

    if (isColliding(puck, playerPaddle)) {
      const hitPower = 6;
      puck.vx = Math.abs(puck.vx) + hitPower * 0.7;
      puck.vy = (puck.y - playerPaddle.y) * 0.5;
    }

    if (isColliding(puck, aiPaddle)) {
      const hitPower = 6;
      puck.vx = -Math.abs(puck.vx) - hitPower * 0.7;
      puck.vy = (puck.y - aiPaddle.y) * 0.5;
    }
  };

  const isColliding = (puck: Puck, paddle: Paddle): boolean => {
    const closestX = Math.max(paddle.x - paddle.width / 2, 
                            Math.min(puck.x, paddle.x + paddle.width / 2));
    const closestY = Math.max(paddle.y - paddle.height / 2, 
                            Math.min(puck.y, paddle.y + paddle.height / 2));
    
    const distance = Math.sqrt(
      Math.pow(puck.x - closestX, 2) + Math.pow(puck.y - closestY, 2)
    );

    return distance < puck.radius;
  };

  const checkGoals = () => {
    const puck = puckRef.current;

    if (goalScoredRef.current) return;

    //проверка гола
    if (puck.x >= TABLE_WIDTH) {
      goalScoredRef.current = true;
      setScore(prev => prev + 1);
      resetPuck();
      return;
    }

    if (puck.x <= 0) {
      goalScoredRef.current = true;
      setAiScore(prev => prev + 1);
      resetPuck();
      return;
    }
  };

  const resetPuck = () => {
    setTimeout(() => {
      goalScoredRef.current = false;
    }, 100);

    puckRef.current.x = TABLE_WIDTH / 2;
    puckRef.current.y = TABLE_HEIGHT / 2;
    
    const angle = (Math.random() * Math.PI / 2) - Math.PI / 4;
    const speed = 3 + Math.random() * 2;
    
    puckRef.current.vx = Math.cos(angle) * speed;
    puckRef.current.vy = Math.sin(angle) * speed;
  };

  const restartGame = () => {
    setScore(0);
    setAiScore(0);
    goalScoredRef.current = false;
    
    puckRef.current = {
      x: TABLE_WIDTH / 2,
      y: TABLE_HEIGHT / 2,
      vx: 3,
      vy: 2,
      radius: 12
    };
    
    playerPaddleRef.current = {
      x: 150,
      y: TABLE_HEIGHT / 2,
      width: 20,
      height: 80
    };
    
    aiPaddleRef.current = {
      x: TABLE_WIDTH - 150,
      y: TABLE_HEIGHT / 2,
      width: 20,
      height: 80
    };

    if (!isPlaying) {
      setIsPlaying(true);
    }
  };

  // Обработка движния мыши (дополнительный вариант управления)
  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!gameCanvasRef.current || !isPlaying || handTracking) return;
    
    const rect = gameCanvasRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    playerPaddleRef.current.x = Math.max(60, Math.min(TABLE_WIDTH / 2 - 40, x));
    playerPaddleRef.current.y = Math.max(60, Math.min(TABLE_HEIGHT - 60, y));
  };

  const renderGame = () => {
    const canvas = gameCanvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, TABLE_WIDTH, TABLE_HEIGHT);
    
    // Фон поля
    ctx.fillStyle = '#1a535c';
    ctx.fillRect(0, 0, TABLE_WIDTH, TABLE_HEIGHT);

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 10]);
    ctx.beginPath();
    ctx.moveTo(TABLE_WIDTH / 2, 0);
    ctx.lineTo(TABLE_WIDTH / 2, TABLE_HEIGHT);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(TABLE_WIDTH / 2, TABLE_HEIGHT / 2, 50, 0, Math.PI * 2);
    ctx.stroke();

    // Ворота
    ctx.strokeStyle = '#ff6b6b';
    ctx.lineWidth = 4;
    ctx.strokeRect(0, (TABLE_HEIGHT - GOAL_HEIGHT) / 2, GOAL_WIDTH, GOAL_HEIGHT);
    ctx.strokeRect(TABLE_WIDTH - GOAL_WIDTH, (TABLE_HEIGHT - GOAL_HEIGHT) / 2, GOAL_WIDTH, GOAL_HEIGHT);

    ctx.fillStyle = 'rgba(255, 107, 107, 0.2)';
    ctx.fillRect(0, (TABLE_HEIGHT - GOAL_HEIGHT) / 2, GOAL_WIDTH, GOAL_HEIGHT);
    ctx.fillRect(TABLE_WIDTH - GOAL_WIDTH, (TABLE_HEIGHT - GOAL_HEIGHT) / 2, GOAL_WIDTH, GOAL_HEIGHT);

    // Клюшка игрока
    ctx.fillStyle = '#4ecdc4';
    ctx.fillRect(
      playerPaddleRef.current.x - playerPaddleRef.current.width / 2,
      playerPaddleRef.current.y - playerPaddleRef.current.height / 2,
      playerPaddleRef.current.width,
      playerPaddleRef.current.height
    );
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.strokeRect(
      playerPaddleRef.current.x - playerPaddleRef.current.width / 2,
      playerPaddleRef.current.y - playerPaddleRef.current.height / 2,
      playerPaddleRef.current.width,
      playerPaddleRef.current.height
    );

    // Клюшка AI
    ctx.fillStyle = '#ff6b6b';
    ctx.fillRect(
      aiPaddleRef.current.x - aiPaddleRef.current.width / 2,
      aiPaddleRef.current.y - aiPaddleRef.current.height / 2,
      aiPaddleRef.current.width,
      aiPaddleRef.current.height
    );

    // Шайба
    ctx.fillStyle = '#ffe66d';
    ctx.beginPath();
    ctx.arc(puckRef.current.x, puckRef.current.y, puckRef.current.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Имена игроков
    ctx.fillStyle = '#ffffff';
    ctx.font = '16px Arial';
    ctx.textAlign = 'center';
    ctx.fillText('PLAYER', TABLE_WIDTH / 4, TABLE_HEIGHT - 15);
    ctx.fillText('AI', 3 * TABLE_WIDTH / 4, TABLE_HEIGHT - 15);
  };

  const startGame = () => {
    setIsPlaying(true);
    restartGame();
  };

  return (
    <div style={{ textAlign: 'center', padding: '20px' }}>
      <h1 style={{ color: '#1a535c', marginBottom: '20px' }}>Air Hockey - Motion Control</h1>
      
      {/* Счет */}
      <div style={{ marginBottom: '20px' }}>
        <div style={{ 
          fontSize: '24px', 
          fontWeight: 'bold',
          color: '#1a535c',
          marginBottom: '10px'
        }}>
          Счет: <span style={{ color: '#4ecdc4' }}>Игрок {score}</span> - 
          <span style={{ color: '#ff6b6b' }}> {aiScore} AI</span>
        </div>
        
        {!isPlaying ? (
          <button onClick={startGame} style={buttonStyle('#4ecdc4')}>
            Start Game
          </button>
        ) : (
          <>
            <button onClick={() => setIsPlaying(false)} style={buttonStyle('#ff6b6b')}>
              Pause Game
            </button>
            <button onClick={restartGame} style={buttonStyle('#ffe66d', '#1a535c')}>
              Restart Game
            </button>
          </>
        )}
        
        <button onClick={() => setShowCamera(!showCamera)} style={buttonStyle('#1a535c')}>
          {showCamera ? 'Hide Camera' : 'Show Camera'}
        </button>

        <button onClick={() => setHandTracking(!handTracking)} 
                style={buttonStyle(handTracking ? '#4ecdc4' : '#95a5a6')}>
          {handTracking ? 'Hand Tracking ON' : 'Hand Tracking OFF'}
        </button>
      </div>

      <div style={{ display: 'flex', justifyContent: 'center', gap: '20px', flexWrap: 'wrap' }}>
        <div style={{ position: 'relative' }}>
          <canvas
            ref={gameCanvasRef}
            width={TABLE_WIDTH}
            height={TABLE_HEIGHT}
            onMouseMove={handleMouseMove}
            style={{
              border: '3px solid #1a535c',
              borderRadius: '10px',
              backgroundColor: '#000',
              cursor: handTracking ? 'default' : 'none'
            }}
          />
          <div style={{ marginTop: '10px', color: '#666' }}>
            {handTracking 
              ? 'Управление: Показывайте ладонь камере. Двигайте рукой - клюшка будет следовать!' 
              : 'Управление: Двигайте мышью по левой половине поля'}
          </div>
        </div>

        {showCamera && (
          <div>
            <canvas
              ref={cameraCanvasRef}
              width={320}
              height={240}
              style={{
                border: '3px solid #1a535c',
                borderRadius: '10px'
              }}
            />
            <video
              ref={webcamVideoRef}
              autoPlay
              playsInline
              style={{ display: 'none' }}
            />
            <div style={{ marginTop: '10px', color: '#666' }}>
              {handTracking 
                ? 'Камера: показывайте ладонь для управления' 
                : 'Камера (включите Hand Tracking)'}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

const buttonStyle = (backgroundColor: string, color: string = 'white') => ({
  padding: '10px 20px',
  fontSize: '14px',
  backgroundColor,
  color,
  border: 'none',
  borderRadius: '5px',
  cursor: 'pointer',
  marginRight: '10px',
  fontWeight: 'bold' as const
});

export default AirHockeyGame;