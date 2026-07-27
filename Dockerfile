FROM node:20-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY . .
ENV HOST=0.0.0.0
ENV NODE_ENV=production
EXPOSE 3847
CMD ["npm", "start"]
