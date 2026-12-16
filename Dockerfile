# 1) Build the React app
FROM node:24-alpine AS web
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# 2) Publish the .NET API
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS api
WORKDIR /src
COPY backend/Hims.Api/Hims.Api.csproj backend/Hims.Api/
RUN dotnet restore backend/Hims.Api/Hims.Api.csproj
COPY backend/ backend/
RUN dotnet publish backend/Hims.Api/Hims.Api.csproj -c Release -o /app --no-restore

# 3) Runtime: API serves the React build from wwwroot
FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
COPY --from=api /app ./
COPY --from=web /src/frontend/dist ./wwwroot
COPY docker-entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh
# Production is fixed in the image. The listen port comes from PORT at start (see entrypoint).
ENV ASPNETCORE_ENVIRONMENT=Production \
    DOTNET_NOLOGO=1
EXPOSE 8080
USER $APP_UID
ENTRYPOINT ["/entrypoint.sh"]
