import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET || 'prepcheck_super_secret_key';

export const verifyToken = (req, res, next) => {
  // 1. Get the token from the request headers
  const authHeader = req.headers['authorization'];
  
  if (!authHeader) {
    return res.status(401).json({ error: 'Access denied. No token provided.' });
  }

  // The header usually looks like "Bearer eyJhbGciOi..."
  const token = authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Access denied. Invalid token format.' });
  }

  try {
    // 2. Verify the token using our secret key
    const verified = jwt.verify(token, JWT_SECRET);
    
    // 3. Attach the user data to the request object so routes can use it
    req.user = verified;
    
    // 4. Move on to the actual route handler
    next();
  } catch (err) {
    res.status(403).json({ error: 'Invalid or expired token.' });
  }
};