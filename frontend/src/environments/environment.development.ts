// // Développement local : API Django lancée avec « python manage.py runserver ».
// export const environment = {
//   production: false,
//   apiUrl: `http://${window.location.hostname}:8000/api/v1`,
// };
// Production : l'API est servie sur le sous-domaine dédié.
export const environment = {
  production: true,
  apiUrl: 'https://api.jodaine-africa.com/api/v1',
};
